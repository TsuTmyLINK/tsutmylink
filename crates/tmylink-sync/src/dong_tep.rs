//! Gửi và tải tệp đính kèm (dong-bo.md mục 6), chạy SONG SONG với vòng đồng bộ văn bản trong cùng [`crate::dong_bo::DongBo::chay`]: tệp lớn không
//! làm chậm thông báo hay lệnh. Gửi tuần tự một tệp một lúc (máy chủ chỉ nhận một tệp đang gửi mỗi thiết bị); tải xuống có vòng riêng nên không
//! phải chờ sau hàng gửi. Dùng chung phiên với vòng đồng bộ.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tokio::sync::{Notify, mpsc, oneshot};
use tokio::time::sleep;

use crate::ban_dem::{BanDem, TomTat};
use crate::dong_bo::{BoPhien, SuKien, khoa};
use crate::ky::KyThietBi;
use crate::loi::{KetQua, Loi};
use crate::lui_dan::LuiDan;
use crate::mang::{Mang, PhanHoi};
use crate::tep::{NoiDung, TepGui};
use crate::thong_diep::doc_ket_qua_tep;

/// Yêu cầu mở một tệp chưa có trong bản đệm.
#[derive(Debug)]
pub(crate) struct YeuCauTai {
    pub van_ban: String,
    pub id: String,
    pub tra: oneshot::Sender<KetQua<Vec<u8>>>,
}

/// Yêu cầu đọc thẳng từ máy chủ, không qua bản đệm (thùng rác, lịch sử sửa); trả thân của trả lời 200.
#[derive(Debug)]
pub(crate) struct YeuCauDoc {
    pub duong: String,
    pub tra: oneshot::Sender<KetQua<Vec<u8>>>,
}

pub(crate) struct DongTep<M: Mang, K: KyThietBi> {
    pub phien: BoPhien<M, K>,
    pub ban_dem: Arc<Mutex<BanDem>>,
    pub bao: mpsc::UnboundedSender<SuKien>,
    pub co_tep: Arc<Notify>,
    pub noi_ngay: Arc<Notify>,
    pub lui: LuiDan,
}

/// Tệp được chọn mà đã hỏng từ 3 lần (tệp lành luôn đi trước) ⇒ nghỉ 1, 2, 4, 8 rồi 15 phút: gửi lại 30 MiB liên tục là đốt dữ liệu di động.
fn nghi_tep_hong(lan: u32) -> Duration {
    match lan / 3 {
        0 => Duration::ZERO,
        n => Duration::from_mins((1 << (n - 1).min(4)).min(15)),
    }
}

/// Tên tệp trong tiêu đề HTTP: UTF-8 mã hoá phần trăm.
fn ma_hoa_ten(s: &str) -> String {
    use std::fmt::Write as _;
    s.bytes().fold(String::with_capacity(s.len() * 3), |mut r, b| {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            r.push(char::from(b));
        } else {
            let _ = write!(r, "%{b:02X}");
        }
        r
    })
}

impl<M: Mang, K: KyThietBi> DongTep<M, K> {
    fn bd(&self) -> KetQua<MutexGuard<'_, BanDem>> {
        khoa(&self.ban_dem)
    }

    /// Không bao giờ tự kết thúc: bên gọi bỏ future này khi bộ máy dừng.
    pub async fn chay(
        &self,
        mut tai: mpsc::UnboundedReceiver<YeuCauTai>,
        mut doc: mpsc::UnboundedReceiver<YeuCauDoc>,
    ) {
        // Vòng riêng: xem thùng rác, lịch sử không phải chờ sau một tệp lớn đang tải.
        let vong_doc = async {
            while let Some(mut y) = doc.recv().await {
                let kq = tokio::select! {
                    kq = self.doc_thang(&y.duong) => kq,
                    () = y.tra.closed() => continue,
                };
                let _ = y.tra.send(kq);
            }
            std::future::pending::<()>().await;
        };
        tokio::join!(self.vong_gui(), vong_doc, async {
            while let Some(mut y) = tai.recv().await {
                let kq = tokio::select! {
                    kq = self.tai_mot(&y.van_ban, &y.id) => kq,
                    // Người dùng đóng tệp trước khi tải xong ⇒ thôi tải.
                    () = y.tra.closed() => continue,
                };
                let _ = y.tra.send(kq);
            }
            std::future::pending::<()>().await;
        });
    }

    async fn vong_gui(&self) {
        let mut lui = self.lui.clone();
        loop {
            let mut nghi = Duration::ZERO;
            let ke = self.bd().and_then(|b| b.tep_gui_ke());
            let loi = match ke {
                Ok(None) => {
                    self.co_tep.notified().await;
                    continue;
                }
                Ok(Some((t, than))) => match self.gui_mot(&t, than).await {
                    Ok(()) => {
                        lui.dat_lai();
                        continue;
                    }
                    Err(e) => {
                        // Mạng và giới hạn tần suất không phải lỗi của tệp: giữ nguyên thứ tự.
                        let loi_cua_tep = match &e {
                            Loi::MayChu { trang_thai, .. } => !matches!(trang_thai, 401 | 408 | 429 | 503),
                            Loi::ThongDiep(_) => true,
                            _ => false,
                        };
                        if loi_cua_tep {
                            let hong = self.bd().and_then(|mut b| b.tep_gui_hong(&t.id)).unwrap_or(0);
                            // Tính theo lúc tệp được CHỌN: lần thứ ba vừa hỏng thì lượt kế là của tệp khác, chưa nghỉ dài.
                            nghi = nghi_tep_hong(hong.saturating_sub(1));
                        }
                        e
                    }
                },
                Err(e) => e,
            };
            let cho_may_chu = match &loi {
                Loi::MayChu {
                    cho_giay: Some(g), ..
                } => Some(Duration::from_secs(*g)),
                _ => None,
            };
            let cho = lui.tiep(cho_may_chu).max(nghi);
            tokio::select! {
                () = sleep(cho) => {}
                () = self.noi_ngay.notified(), if cho_may_chu.is_none() => {}
                // Đang nghỉ dài vì tệp hỏng: tệp mới xếp vào thì gửi ngay.
                () = self.co_tep.notified(), if cho_may_chu.is_none() && !nghi.is_zero() => {}
            }
        }
    }

    /// `Ok` = tệp đã rời hàng chờ (máy chủ nhận, hoặc từ chối hẳn và đã ghi mã lỗi); `Err` = thử lại sau.
    async fn gui_mot(&self, t: &TepGui, than: Vec<u8>) -> KetQua<()> {
        let dau = vec![
            ("x-van-ban", t.van_ban.clone()),
            ("x-ten-tep", ma_hoa_ten(&t.ten)),
            ("x-sha256", t.sha256.clone()),
        ];
        let phien = self.phien.lay().await?;
        let r = self
            .phien
            .mang
            .gui_tep(&format!("/v1/tep/{}", t.id), &phien.ma, dau, than)
            .await?;
        match r.trang_thai {
            200 | 201 => {
                let b = doc_ket_qua_tep(&r.than, &t.id)?;
                self.bd()?.xong_tep_gui(&t.id, &b)?;
                let _ = self.bao.send(SuKien::DuLieuDoi(TomTat {
                    cap_nhat: 1,
                    ..TomTat::default()
                }));
                Ok(())
            }
            400 | 403 | 404 | 413 | 422 => {
                // Không có mã lỗi của API (trang chặn của nhà cung cấp, bản đang triển khai) ⇒ chưa phải lời từ chối: thử lại sau.
                let ma = match r.thanh_loi() {
                    Loi::MayChu { loi, .. } if !loi.is_empty() => loi,
                    e => return Err(e),
                };
                if self.bd()?.tep_gui_loi(&t.id, &ma)? {
                    let _ = self.bao.send(SuKien::TepBiTuChoi {
                        id: t.id.clone(),
                        ma_loi: ma,
                    });
                }
                Ok(())
            }
            _ => Err(self.loi_phien(&r, &phien.ma).await),
        }
    }

    /// `401` ⇒ bỏ phiên đang dùng. Thu hồi thật do vòng đồng bộ xử lý (máy chủ đóng WebSocket `4401`): ở đây chỉ đánh thức nó.
    async fn loi_phien(&self, r: &PhanHoi, phien: &str) -> Loi {
        if r.trang_thai == 401 {
            self.phien.bo(phien).await;
            self.noi_ngay.notify_waiters();
        }
        r.thanh_loi()
    }

    async fn doc_thang(&self, duong: &str) -> KetQua<Vec<u8>> {
        let mut da_doi_phien = false;
        loop {
            let phien = self.phien.lay().await?;
            let r = self.phien.mang.gui(duong, Some(&phien.ma), None).await?;
            match r.trang_thai {
                200 => return Ok(r.than),
                401 if !da_doi_phien => {
                    da_doi_phien = true;
                    if let Loi::ThuHoi = self.loi_phien(&r, &phien.ma).await {
                        return Err(Loi::ThuHoi);
                    }
                }
                _ => return Err(r.thanh_loi()),
            }
        }
    }

    async fn tai_mot(&self, van_ban: &str, id: &str) -> KetQua<Vec<u8>> {
        let (san, co) = {
            let mut b = self.bd()?;
            let san = b.doc_tep_dem(van_ban, id)?;
            let co = b
                .tep_van_ban(van_ban)?
                .into_iter()
                .find(|t| t.id == id)
                .map(|t| t.co);
            (san, co)
        };
        if let Some(t) = san {
            return Ok(t);
        }
        let co = co
            .and_then(|n| usize::try_from(n).ok())
            .ok_or(Loi::Kho(tmylink_core::Error::AttachmentNotFound))?;
        let mut da_doi_phien = false;
        loop {
            let phien = self.phien.lay().await?;
            let r = self
                .phien
                .mang
                .tai_tep(&format!("/v1/tep/{id}"), &phien.ma, co)
                .await?;
            match r.trang_thai {
                200 => {
                    let nd = NoiDung::moi(&r.than);
                    self.bd()?.luu_tep_dem(van_ban, id, &nd)?;
                    return Ok(r.than);
                }
                404 => return Err(Loi::Kho(tmylink_core::Error::AttachmentNotFound)),
                401 if !da_doi_phien => {
                    da_doi_phien = true;
                    if let Loi::ThuHoi = self.loi_phien(&r, &phien.ma).await {
                        return Err(Loi::ThuHoi);
                    }
                }
                _ => return Err(r.thanh_loi()),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn ten_tep_ma_hoa_phan_tram() {
        assert_eq!(super::ma_hoa_ten("Công văn-1.pdf"), "C%C3%B4ng%20v%C4%83n-1.pdf");
        assert_eq!(super::ma_hoa_ten("a\r\nX: 1"), "a%0D%0AX%3A%201");
    }
}
