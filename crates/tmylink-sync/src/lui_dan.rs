//! Lùi dần khi nối lại: hàm mũ có "jitter đầy đủ" (chờ ngẫu nhiên trong `[0, min(tran, goc * 2^n)]`) để hàng trăm máy
//! của một đơn vị không cùng ập vào máy chủ sau một lần mất mạng; `Retry-After` của máy chủ (429/503) thắng nếu lớn hơn.

use std::time::Duration;

/// Bộ đếm lùi dần.
#[derive(Debug, Clone)]
pub struct LuiDan {
    goc: Duration,
    tran: Duration,
    lan: u32,
}

impl LuiDan {
    /// Lùi từ `goc`, không quá `tran`.
    #[must_use]
    pub fn moi(goc: Duration, tran: Duration) -> Self {
        Self { goc, tran, lan: 0 }
    }

    /// Mặc định của app: 1 giây tới 60 giây.
    #[must_use]
    pub fn mac_dinh() -> Self {
        Self::moi(Duration::from_secs(1), Duration::from_secs(60))
    }

    /// Thời gian chờ trước lần thử kế; `cho_may_chu` = `Retry-After` nếu có.
    pub fn tiep(&mut self, cho_may_chu: Option<Duration>) -> Duration {
        let mu = 1u32.checked_shl(self.lan.min(20)).unwrap_or(u32::MAX);
        let tran = self.goc.saturating_mul(mu).min(self.tran);
        self.lan = self.lan.saturating_add(1);
        let ngau_nhien = tran.mul_f64(ngau_nhien_0_1());
        // Không bao giờ 0 tuyệt đối: tránh vòng quay nóng khi máy chủ trả lỗi tức thì.
        let cho = ngau_nhien.max(Duration::from_millis(50));
        cho_may_chu.map_or(cho, |m| m.min(Duration::from_secs(3600)).max(cho))
    }

    /// Đã nối được: lần lỗi kế bắt đầu lại từ `goc`.
    pub fn dat_lai(&mut self) {
        self.lan = 0;
    }

    /// Số lần lỗi liên tiếp.
    #[must_use]
    pub fn so_lan(&self) -> u32 {
        self.lan
    }
}

fn ngau_nhien_0_1() -> f64 {
    let mut b = [0u8; 4];
    // Không lấy được entropy (không xảy ra trên nền tảng hỗ trợ) ⇒ chờ tối đa: an toàn cho máy chủ.
    if getrandom::fill(&mut b).is_err() {
        return 1.0;
    }
    f64::from(u32::from_le_bytes(b)) / f64::from(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tang_dan_co_tran_va_dat_lai() {
        let mut l = LuiDan::moi(Duration::from_secs(1), Duration::from_secs(8));
        for n in 0..40 {
            let c = l.tiep(None);
            let tran = Duration::from_secs(1u64 << n.min(3));
            assert!(c <= tran.max(Duration::from_millis(50)), "lần {n}: {c:?}");
        }
        assert_eq!(l.so_lan(), 40);
        l.dat_lai();
        assert!(l.tiep(None) <= Duration::from_secs(1));
        // Retry-After lớn hơn thắng; bị chặn ở 1 giờ.
        assert_eq!(l.tiep(Some(Duration::from_secs(30))), Duration::from_secs(30));
        assert_eq!(
            l.tiep(Some(Duration::from_secs(99_999))),
            Duration::from_secs(3600)
        );
    }
}
