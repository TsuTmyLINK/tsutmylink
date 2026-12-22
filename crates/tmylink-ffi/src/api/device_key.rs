//! Khoá thiết bị chế độ Đơn vị trên Windows (CNG: TPM ⇒ phần mềm KSP) - bọc `tmylink-khoa` (ADR-0022 mục 2.4, T53).
//! Khoá riêng không bao giờ qua cầu: Dart chỉ nhận SPKI DER và chữ ký. Android dùng Keystore qua kênh
//! `com.tsumind.tmylink/device_key` (Kotlin), không qua các hàm này. Nền tảng khác ⇒ `device_key.unsupported`.

use tmylink_khoa::LoiKhoa;

use super::error::{ApiError, ApiResult};

impl From<LoiKhoa> for ApiError {
    fn from(e: LoiKhoa) -> Self {
        let ma = match e {
            LoiKhoa::KhongHoTro => "device_key.unsupported",
            LoiKhoa::TenSai => "device_key.bad_name",
            LoiKhoa::KhongCo => "device_key.missing",
            LoiKhoa::DuLieuSai | LoiKhoa::HeThong(_) => "device_key.os",
        };
        Self::new(ma, e.to_string())
    }
}

/// Khoá vừa sinh.
#[derive(Debug, Clone)]
pub struct DeviceKeyCreated {
    /// SPKI DER của khoá công khai P-256 (gửi máy chủ khi kích hoạt).
    pub public_key_spki: Vec<u8>,
    /// `true` khi khoá nằm trong TPM.
    pub hardware: bool,
}

/// Sinh khoá P-256 mới tên `name` (khoá cũ cùng tên bị xoá trước).
pub fn device_key_create(name: String) -> ApiResult<DeviceKeyCreated> {
    let k = tmylink_khoa::tao(&name)?;
    Ok(DeviceKeyCreated {
        public_key_spki: k.spki,
        hardware: k.phan_cung,
    })
}

/// Ký ES256 ⇒ chữ ký thô `r || s` 64 byte.
pub fn device_key_sign(name: String, data: Vec<u8>) -> ApiResult<Vec<u8>> {
    Ok(tmylink_khoa::ky(&name, &data)?.to_vec())
}

/// SPKI DER của khoá `name`, `None` khi chưa có (vd. hồ sơ người dùng Windows bị dựng lại).
pub fn device_key_public(name: String) -> ApiResult<Option<Vec<u8>>> {
    Ok(tmylink_khoa::khoa_cong_khai(&name)?)
}

/// Xoá khoá `name` (không có ⇒ vẫn thành công).
pub fn device_key_delete(name: String) -> ApiResult<()> {
    Ok(tmylink_khoa::xoa(&name)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loi_khoa_ra_ma_on_dinh() {
        let e: ApiError = LoiKhoa::HeThong(0x8009_0016).into();
        assert_eq!(e.code, "device_key.os");
        assert!(e.detail.contains("80090016"));
        assert_eq!(ApiError::from(LoiKhoa::KhongCo).code, "device_key.missing");
        #[cfg(not(windows))]
        assert_eq!(
            device_key_create("tmylink.unit_device_key.v1".into())
                .err()
                .map(|e| e.code),
            Some("device_key.unsupported".into())
        );
    }
}
