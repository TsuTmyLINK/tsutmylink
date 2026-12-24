//! Mỗi tệp bản đệm đơn vị chỉ một bộ máy đồng bộ chạy trong tiến trình (TT5 B3c). Android: giao diện và tác vụ nền
//! `WorkManager` là hai isolate Dart trong CÙNG tiến trình, dùng chung thư viện Rust này; hai bộ máy cùng thiết bị sẽ thay
//! thế nhau ở máy chủ (`4000`) và cùng ghi một hàng đợi lệnh.
//!
//! - **Giao diện** luôn được quyền: đang có bên giữ (tác vụ nền, hoặc bộ máy mồ côi của activity đã huỷ) ⇒ yêu cầu nhường,
//!   chờ nhả.
//! - **Tác vụ nền** nhường giao diện: đang có bên giữ ⇒ gọi dậy ([`Quyen::cho_goi`]: bên giữ còn sống thì thử nối ngay,
//!   mồ côi thì tự nhả), chờ ngắn, vẫn bận ⇒ bỏ lượt.

use std::collections::HashMap;
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tokio::sync::{Notify, watch};

#[derive(Clone)]
struct TinHieu {
    nhuong: Arc<watch::Sender<bool>>,
    goi: Arc<Notify>,
}

#[derive(Default)]
struct So {
    ke_tiep: u64,
    giu: HashMap<String, (u64, TinHieu)>,
}

static SO: LazyLock<(Mutex<So>, Condvar)> = LazyLock::new(Default::default);

fn so() -> MutexGuard<'static, So> {
    // Không có mã nào hoảng khi đang giữ khoá này; khoá "nhiễm độc" vẫn dùng được (sổ chỉ là bảng tra).
    SO.0.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Quyền chạy bộ máy trên một bản đệm; nhả khi bỏ (drop).
pub(crate) struct Quyen {
    duong: String,
    so_hieu: u64,
    tin: TinHieu,
}

impl Quyen {
    /// Giành quyền trên `duong`, chờ bên đang giữ nhả tối đa `cho`. `nen` = tác vụ nền (chỉ gọi dậy, không đuổi).
    /// `None` ⇒ vẫn bận. Chặn luồng hiện tại - không gọi trong ngữ cảnh async.
    pub(crate) fn gianh(duong: &str, nen: bool, cho: Duration) -> Option<Self> {
        let het = Instant::now() + cho;
        let mut s = so();
        let mut da_bao = None;
        while let Some((so_hieu, tin)) = s.giu.get(duong) {
            // Mỗi bên giữ báo một lần (bên giữ có thể đổi trong lúc chờ).
            if da_bao != Some(*so_hieu) {
                da_bao = Some(*so_hieu);
                if nen {
                    tin.goi.notify_one();
                } else {
                    tin.nhuong.send_replace(true);
                }
            }
            let con = het.checked_duration_since(Instant::now())?;
            s =
                SO.1.wait_timeout(s, con)
                    .unwrap_or_else(PoisonError::into_inner)
                    .0;
        }
        s.ke_tiep += 1;
        let q = Self {
            duong: duong.to_owned(),
            so_hieu: s.ke_tiep,
            tin: TinHieu {
                nhuong: Arc::new(watch::channel(false).0),
                goi: Arc::new(Notify::new()),
            },
        };
        s.giu.insert(q.duong.clone(), (q.so_hieu, q.tin.clone()));
        Some(q)
    }

    /// Xong khi có bên đòi nhường (hoặc [`Self::tu_nhuong`]).
    pub(crate) fn cho_nhuong(&self) -> impl Future<Output = ()> + Send + 'static {
        let mut r = self.tin.nhuong.subscribe();
        async move {
            let _ = r.wait_for(|x| *x).await;
        }
    }

    /// Tay cầm cho tác vụ đẩy sự kiện: chờ gọi dậy, và tự đòi nhường khi Dart không còn nghe.
    pub(crate) fn tay(&self) -> Tay {
        Tay(self.tin.clone())
    }
}

impl Drop for Quyen {
    fn drop(&mut self) {
        let mut s = so();
        if s.giu.get(&self.duong).is_some_and(|(n, _)| *n == self.so_hieu) {
            s.giu.remove(&self.duong);
        }
        drop(s);
        SO.1.notify_all();
    }
}

pub(crate) struct Tay(TinHieu);

impl Tay {
    pub(crate) async fn cho_goi(&self) {
        self.0.goi.notified().await;
    }

    pub(crate) fn tu_nhuong(&self) {
        self.0.nhuong.send_replace(true);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    const NGAN: Duration = Duration::from_millis(50);
    const DAI: Duration = Duration::from_secs(10);

    /// Bên giữ chạy trên luồng riêng: nhả khi bị đòi nhường.
    fn giu_toi_khi_nhuong(q: Quyen) -> thread::JoinHandle<()> {
        thread::spawn(move || {
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(q.cho_nhuong());
            drop(q);
        })
    }

    #[test]
    fn giao_dien_doi_tac_vu_nen_nhuong() {
        let t = giu_toi_khi_nhuong(Quyen::gianh("a", true, NGAN).unwrap());
        let ui = Quyen::gianh("a", false, DAI).unwrap();
        t.join().unwrap();
        // Bên cũ nhả không được xoá nhầm quyền của bên mới.
        assert!(Quyen::gianh("a", true, NGAN).is_none());
        drop(ui);
        assert!(Quyen::gianh("a", true, NGAN).is_some());
    }

    #[test]
    fn tac_vu_nen_khong_duoi_giao_dien_chi_goi_day() {
        let ui = Quyen::gianh("b", false, NGAN).unwrap();
        assert!(Quyen::gianh("b", true, NGAN).is_none());
        assert!(!*ui.tin.nhuong.borrow());
        // Đã được gọi: lần chờ kế xong ngay.
        tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap()
            .block_on(async { tokio::time::timeout(DAI, ui.tay().cho_goi()).await })
            .unwrap();
        // Bản đệm khác không liên quan.
        assert!(Quyen::gianh("b2", true, NGAN).is_some());
    }

    #[test]
    fn ben_giu_mo_coi_tu_nha_thi_tac_vu_nen_gianh_duoc() {
        let ui = Quyen::gianh("c", false, NGAN).unwrap();
        let t = thread::spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
            let tay = ui.tay();
            rt.block_on(tay.cho_goi());
            tay.tu_nhuong();
            rt.block_on(ui.cho_nhuong());
            drop(ui);
        });
        assert!(Quyen::gianh("c", true, DAI).is_some());
        t.join().unwrap();
    }

    #[test]
    fn ben_giu_treo_thi_het_han_cho() {
        let _treo = Quyen::gianh("d", true, NGAN).unwrap();
        assert!(Quyen::gianh("d", false, NGAN).is_none());
    }
}
