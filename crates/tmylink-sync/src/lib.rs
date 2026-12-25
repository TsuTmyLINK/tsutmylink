//! Lõi đồng bộ thời gian thực chế độ Đơn vị của Tsu Tmy LINK (ADR-0022, Phase TT3; giao thức `docs/api/dong-bo.md`).
//!
//! - [`thong_diep`]: bộ đọc chặt mọi thông điệp từ máy chủ (fuzz `sync_message`) + bộ dựng thông điệp gửi lên.
//! - [`ban_dem`]: bản đệm SQLCipher riêng của chế độ Đơn vị + hàng đợi lệnh bền (gửi lại cùng `khoa` ⇒ không áp hai lần).
//! - [`dong_bo`] (tính năng `mang`): bộ máy kết nối - phiên ký ES256, ảnh chụp, kéo thay đổi, WebSocket, gửi lô lệnh,
//!   thu hồi, nối lại có lùi dần.
//! - [`tep`]: tệp đính kèm trong bản đệm; [`dong_tep`] (tính năng `mang`): gửi/tải tệp song song với đồng bộ văn bản.

pub mod ban_dem;
#[cfg(feature = "mang")]
pub mod dong_bo;
#[cfg(feature = "mang")]
pub mod dong_tep;
pub mod ky;
pub mod loi;
pub mod lui_dan;
#[cfg(feature = "mang")]
pub mod mang;
pub mod tep;
pub mod thong_diep;

pub use ban_dem::{BanDem, DanhTinh, LenhLoi, LenhMoi, TomTat};
pub use loi::{KetQua, Loi, SaiThongDiep};
