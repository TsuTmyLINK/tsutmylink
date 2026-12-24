//! Khoá thiết bị ES256 (ECDSA P-256 + SHA-256) cho chế độ Đơn vị trên Windows (ADR-0022 mục 2.4, THREAT_MODEL T53).
//!
//! Khoá riêng sinh và nằm trong CNG: ưu tiên TPM (`Microsoft Platform Crypto Provider`), máy không có TPM dùng được ⇒
//! `Microsoft Software Key Storage Provider` (khoá bọc DPAPI theo người dùng, chính sách xuất = 0). Khoá riêng KHÔNG BAO
//! GIỜ ra khỏi kho khoá: crate chỉ trả SPKI DER của khoá công khai và chữ ký thô `r || s` 64 byte (máy chủ kiểm bằng
//! WebCrypto). Android dùng Keystore qua Kotlin (`DeviceKey.kt`), không qua crate này.
//!
//! Ngoài Windows mọi hàm trả [`LoiKhoa::KhongHoTro`]; phần dựng SPKI ([`spki`]) thuần Rust, kiểm được ở mọi nền tảng.

#[cfg(windows)]
mod cng;
pub mod spki;

/// Lỗi kho khoá. Không mang chi tiết hệ thống ngoài mã `HRESULT` (không có dữ liệu người dùng).
#[derive(Debug, Clone, thiserror::Error, PartialEq, Eq)]
pub enum LoiKhoa {
    /// Nền tảng không có kho khoá này (ngoài Windows).
    #[error("nền tảng không hỗ trợ khoá thiết bị")]
    KhongHoTro,
    /// Tên khoá sai khuôn (chỉ `A-Z a-z 0-9 . _ -`, 1-64 ký tự).
    #[error("tên khoá sai khuôn")]
    TenSai,
    /// Chưa có khoá tên này.
    #[error("không có khoá thiết bị")]
    KhongCo,
    /// Kho khoá trả dữ liệu sai khuôn (khoá công khai không phải P-256, chữ ký không đủ 64 byte).
    #[error("kho khoá trả dữ liệu sai khuôn")]
    DuLieuSai,
    /// Lỗi của CNG (mã `HRESULT`).
    #[error("kho khoá hệ thống lỗi 0x{0:08X}")]
    HeThong(u32),
}

/// Khoá vừa sinh.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KhoaMoi {
    /// SPKI DER (91 byte) của khoá công khai P-256.
    pub spki: Vec<u8>,
    /// `true` khi khoá nằm trong TPM; `false` khi lùi về kho phần mềm.
    pub phan_cung: bool,
}

fn kiem_ten(ten: &str) -> Result<(), LoiKhoa> {
    let hop_le = (1..=64).contains(&ten.len())
        && ten
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'));
    if hop_le { Ok(()) } else { Err(LoiKhoa::TenSai) }
}

/// Chọn khoá từ kết quả mở lần lượt từng kho (`true` = TPM). TPM lỗi mà kho phần mềm cũng không có khoá ⇒ báo LỖI TPM, không
/// báo "không có khoá": khoá có thể vẫn nằm trong TPM, app phải thử lại thay vì bảo người dùng rời đơn vị.
#[cfg(any(windows, test))]
fn tim_o<T>(
    cac_kho: impl Iterator<Item = (bool, Result<Option<T>, LoiKhoa>)>,
) -> Result<Option<(T, bool)>, LoiKhoa> {
    let mut loi_tpm = None;
    for (phan_cung, ket) in cac_kho {
        match ket {
            Ok(Some(khoa)) => return Ok(Some((khoa, phan_cung))),
            Ok(None) => {}
            Err(e) if phan_cung => loi_tpm = Some(e),
            Err(e) => return Err(e),
        }
    }
    loi_tpm.map_or(Ok(None), Err)
}

/// Sinh khoá P-256 mới tên `ten` (khoá cũ cùng tên, nếu có, bị xoá trước - kích hoạt lại luôn dùng khoá mới).
pub fn tao(ten: &str) -> Result<KhoaMoi, LoiKhoa> {
    kiem_ten(ten)?;
    #[cfg(windows)]
    {
        cng::tao(ten)
    }
    #[cfg(not(windows))]
    {
        Err(LoiKhoa::KhongHoTro)
    }
}

/// Ký `du_lieu` (băm SHA-256 trong crate rồi ký băm) ⇒ chữ ký thô `r || s`.
pub fn ky(ten: &str, du_lieu: &[u8]) -> Result<[u8; 64], LoiKhoa> {
    kiem_ten(ten)?;
    #[cfg(windows)]
    {
        use sha2::Digest;
        cng::ky(ten, &sha2::Sha256::digest(du_lieu).into())
    }
    #[cfg(not(windows))]
    {
        let _ = du_lieu;
        Err(LoiKhoa::KhongHoTro)
    }
}

/// SPKI DER của khoá `ten`, `None` khi chưa có.
pub fn khoa_cong_khai(ten: &str) -> Result<Option<Vec<u8>>, LoiKhoa> {
    kiem_ten(ten)?;
    #[cfg(windows)]
    {
        cng::khoa_cong_khai(ten)
    }
    #[cfg(not(windows))]
    {
        Err(LoiKhoa::KhongHoTro)
    }
}

/// Xoá khoá `ten` ở mọi kho (không có ⇒ vẫn `Ok`).
pub fn xoa(ten: &str) -> Result<(), LoiKhoa> {
    kiem_ten(ten)?;
    #[cfg(windows)]
    {
        cng::xoa(ten)
    }
    #[cfg(not(windows))]
    {
        Err(LoiKhoa::KhongHoTro)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tpm_loi_tam_khong_bi_coi_la_mat_khoa() {
        let loi = LoiKhoa::HeThong(0x8028_0803);
        let tim = |tpm, mem| tim_o([(true, tpm), (false, mem)].into_iter());
        assert_eq!(tim(Err(loi.clone()), Ok(None)), Err(loi.clone()));
        assert_eq!(tim(Err(loi.clone()), Ok(Some(1))), Ok(Some((1, false))));
        assert_eq!(tim(Ok(Some(2)), Err(loi.clone())), Ok(Some((2, true))));
        assert_eq!(tim(Ok(None), Ok(None)), Ok(None));
        assert_eq!(tim(Ok(None), Err(loi.clone())), Err(loi));
    }

    #[test]
    fn ten_khoa_hop_le() {
        assert!(kiem_ten("tmylink.unit_device_key.v1").is_ok());
        for sai in ["", "co dau cach", "a/b", "khóa", &"x".repeat(65)] {
            assert_eq!(kiem_ten(sai), Err(LoiKhoa::TenSai), "{sai}");
        }
    }

    #[cfg(not(windows))]
    #[test]
    fn ngoai_windows_khong_ho_tro() {
        assert_eq!(tao("k"), Err(LoiKhoa::KhongHoTro));
        assert_eq!(ky("k", b"x"), Err(LoiKhoa::KhongHoTro));
        assert_eq!(xoa("k"), Err(LoiKhoa::KhongHoTro));
        assert_eq!(khoa_cong_khai("k"), Err(LoiKhoa::KhongHoTro));
        assert_eq!(xoa("k/"), Err(LoiKhoa::TenSai));
    }
}
