//! Lỗi có kiểu của lõi đồng bộ. Như `tmylink-core`, KHÔNG trả chuỗi hiển thị: giao diện dịch theo [`Loi::ma`].

/// Kết quả của lõi đồng bộ.
pub type KetQua<T, E = Loi> = std::result::Result<T, E>;

/// Lý do thông điệp từ máy chủ bị từ chối (bộ đọc chặt - THREAT_MODEL T55: dữ liệu mạng là không tin cậy).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaiThongDiep {
    /// Không phải JSON hợp lệ hoặc không phải đối tượng.
    KhongPhaiJson,
    /// Trường `v` thiếu hoặc khác phiên bản bản này hiểu.
    PhienBan,
    /// Thiếu trường bắt buộc hoặc sai kiểu.
    Truong(&'static str),
    /// Vượt trần (cỡ, số phần tử, độ sâu).
    QuaLon,
}

/// Lỗi của lõi đồng bộ.
#[derive(Debug, thiserror::Error)]
pub enum Loi {
    /// Kho mã hoá của lõi (mở, sai khoá, SQLite).
    #[error("kho mã hoá: {0}")]
    Kho(#[from] tmylink_core::Error),
    /// SQLite của bản đệm.
    #[error("bản đệm: {0}")]
    BanDem(#[from] rusqlite::Error),
    /// Bản đệm có lược đồ mới hơn bản này hiểu (app bị hạ cấp).
    #[error("bản đệm có lược đồ mới hơn")]
    LuocDoMoiHon,
    /// Thông điệp từ máy chủ sai khuôn.
    #[error("thông điệp sai: {0:?}")]
    ThongDiep(SaiThongDiep),
    /// Lệnh app định gửi sai khuôn (lỗi lập trình ở giao diện - không vào hàng đợi).
    #[error("lệnh sai: {0}")]
    LenhSai(&'static str),
    /// Cấu hình sai (địa chỉ máy chủ không phải HTTPS...).
    #[error("cấu hình sai: {0}")]
    CauHinh(&'static str),
    /// Lỗi mạng (kết nối, TLS, hết giờ) - thử lại sau.
    #[error("mạng: {0}")]
    Mang(String),
    /// Máy chủ trả lỗi HTTP có mã `loi` (dong-bo.md mục 7).
    #[error("máy chủ {trang_thai} {loi}")]
    MayChu {
        /// Mã HTTP.
        trang_thai: u16,
        /// Mã lỗi `loi` của thân (rỗng nếu thân không đọc được).
        loi: String,
        /// Số giây chờ (`Retry-After`) khi có.
        cho_giay: Option<u64>,
    },
    /// Thiết bị hoặc tài khoản bị thu hồi/khoá: bản đệm ĐÃ bị xoá, cần kích hoạt lại.
    #[error("thiết bị bị thu hồi")]
    ThuHoi,
    /// Ký thách thức phiên thất bại (kho khoá phần cứng từ chối, người dùng huỷ xác thực).
    #[error("ký thất bại")]
    Ky,
    /// Bộ máy đồng bộ đã dừng.
    #[error("đã dừng")]
    DaDung,
}

impl Loi {
    /// Mã ổn định để giao diện dịch.
    #[must_use]
    pub fn ma(&self) -> &'static str {
        match self {
            Self::Kho(e) => e.code(),
            Self::BanDem(_) => "ban_dem",
            Self::LuocDoMoiHon => "luoc_do_moi_hon",
            Self::ThongDiep(_) => "thong_diep_sai",
            Self::LenhSai(_) => "lenh_sai",
            Self::CauHinh(_) => "cau_hinh_sai",
            Self::Mang(_) => "mang",
            Self::MayChu { .. } => "may_chu",
            Self::ThuHoi => "thu_hoi",
            Self::Ky => "ky_that_bai",
            Self::DaDung => "da_dung",
        }
    }

    /// Lỗi tạm (mạng, 5xx, 429, 503): giữ hàng đợi, thử lại có lùi dần.
    #[must_use]
    pub fn la_tam(&self) -> bool {
        match self {
            Self::Mang(_) => true,
            Self::MayChu { trang_thai, .. } => *trang_thai >= 500 || *trang_thai == 429 || *trang_thai == 408,
            _ => false,
        }
    }
}

impl From<SaiThongDiep> for Loi {
    fn from(s: SaiThongDiep) -> Self {
        Self::ThongDiep(s)
    }
}
