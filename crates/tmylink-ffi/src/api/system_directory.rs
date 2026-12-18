//! Danh bạ hệ thống (QT4, ADR-0019 mục 2.4): bản phát có chữ ký do trang quản trị phát, app chỉ đọc.
//!
//! Khác `directory.rs` (danh bạ riêng trong kho mã hoá trên máy). Giao diện truyền thư mục giữ bản tốt cuối; nguồn phát (URL + khoá
//! ghim + bản mang theo bộ cài) là hằng chọn lúc dựng, giao diện không đổi được. `current` và `check` có thể chờ khoá tệp tới 2 giây:
//! không có hàm `sync` nào ở đây, cầu chạy chúng trên nhóm luồng, không chặn luồng giao diện.
//!
//! **Cổng nguồn thử**: biến dựng `TMY_DANHBA_NGUON=thu` chọn [`feed::STAGING`] và CHỈ được dùng ở bản dựng debug. Bản dựng phát hành
//! (release/profile) có biến này thì không biên dịch được (khẳng định hằng bên dưới; CI kiểm cổng này tồn tại).

use tmylink_core::directory::content::{Directory, Entry, Group};
use tmylink_core::directory::feed::{self, Checked, Feed};
use tmylink_core::directory::store::Store;

use super::directory::DirectoryHandle;
use super::error::{ApiError, ApiResult};

/// Giá trị biến dựng chọn nguồn (đọc lúc biên dịch; cargo dựng lại khi biến đổi).
const NGUON: Option<&str> = option_env!("TMY_DANHBA_NGUON");

const _: () = assert!(
    cfg!(debug_assertions) || NGUON.is_none(),
    "TMY_DANHBA_NGUON chỉ dùng cho bản dựng debug: bản phát hành không được trỏ tới nguồn thử"
);

/// Nguồn đang dùng: `thu` ⇒ staging; không đặt ⇒ production (chưa có khoá production thì không có nguồn nào).
fn selected() -> Option<Feed> {
    selected_for(NGUON)
}

fn selected_for(nguon: Option<&str>) -> Option<Feed> {
    match nguon {
        Some("thu") => Some(feed::STAGING),
        // Giá trị lạ ở bản debug: không đoán, coi như không có nguồn (lỗi gõ không được âm thầm thành production).
        Some(_) => None,
        None => feed::PRODUCTION,
    }
}

/// Kho của nguồn `f`, đã nhận bản mang theo bộ cài nếu nó mới hơn bản đang giữ (máy mới cài, hoặc bộ cài mới hơn bản đã nhận):
/// mức chống hạ phiên bản có từ trước lượt tải đầu tiên và không có mạng vẫn thấy bản kèm theo.
fn store_of(dir: String, f: &Feed) -> Store {
    let store = Store::new(dir, f.ring);
    if let Some(b) = f.bundled {
        store.adopt_bundled(b);
    }
    store
}

/// Một nhóm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemGroupDto {
    /// Khoá ổn định.
    pub key: String,
    /// Tên hiển thị.
    pub name: String,
    /// Tên biểu tượng (lạ ⇒ giao diện dùng biểu tượng mặc định).
    pub icon: String,
    /// Thứ tự hiển thị.
    pub order: u32,
}

/// Một mục.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemEntryDto {
    /// Khoá ổn định (ghép với dữ liệu riêng trên máy).
    pub key: String,
    /// Khoá nhóm, `None` = không nhóm.
    pub group: Option<String>,
    /// Tên hiển thị.
    pub name: String,
    /// Mô tả.
    pub description: String,
    /// Liên kết (đã qua bộ kiểm URL).
    pub url: String,
    /// Từ khoá tìm kiếm.
    pub keywords: Vec<String>,
    /// Dùng đăng nhập một lần.
    pub sso: bool,
    /// Thứ tự trong nhóm.
    pub order: u32,
}

/// Danh bạ hệ thống đã kiểm đủ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemDirectoryDto {
    /// Số phát hành (≤ 2^53 - 1, lõi đã kiểm).
    pub number: i64,
    /// Thời điểm phát (ISO 8601 UTC).
    pub issued_at: String,
    /// Các nhóm.
    pub groups: Vec<SystemGroupDto>,
    /// Các mục.
    pub entries: Vec<SystemEntryDto>,
}

/// Kết quả một lượt kiểm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemDirectoryOutcome {
    /// Bản dựng không có nguồn phát (chưa có khoá production): không gọi mạng.
    NoSource,
    /// Có bản mới hợp lệ, đã giữ.
    Updated,
    /// Không đổi.
    Unchanged,
    /// Không tải được; giữ bản tốt cuối.
    Unreachable,
    /// Tải được nhưng bị bỏ; giữ bản tốt cuối.
    Rejected,
}

/// Kết quả lượt kiểm cho giao diện.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemDirectoryCheckDto {
    /// Kết quả.
    pub outcome: SystemDirectoryOutcome,
    /// Lý do bị bỏ (tiếng Việt, chỉ để chẩn đoán; không chứa dữ liệu từ máy chủ).
    pub reason: Option<String>,
    /// Bản mới khi [`SystemDirectoryOutcome::Updated`].
    pub directory: Option<SystemDirectoryDto>,
}

fn group(g: Group) -> SystemGroupDto {
    SystemGroupDto {
        key: g.khoa,
        name: g.ten,
        icon: g.bieu_tuong,
        order: g.thu_tu,
    }
}

fn entry(e: Entry) -> SystemEntryDto {
    SystemEntryDto {
        key: e.khoa,
        group: e.nhom,
        name: e.ten,
        description: e.mo_ta,
        url: e.url,
        keywords: e.tu_khoa,
        sso: e.sso,
        order: e.thu_tu,
    }
}

fn dto(d: Directory) -> SystemDirectoryDto {
    SystemDirectoryDto {
        // Lõi đã giới hạn số ≤ 2^53 - 1; vượt (không xảy ra) thì kẹp chứ không quấn âm.
        number: i64::try_from(d.number).unwrap_or(i64::MAX),
        issued_at: d.issued_at,
        groups: d.groups.into_iter().map(group).collect(),
        entries: d.entries.into_iter().map(entry).collect(),
    }
}

fn outcome(c: Checked) -> SystemDirectoryCheckDto {
    let (outcome, reason, directory) = match c {
        Checked::Updated(d) => (SystemDirectoryOutcome::Updated, None, Some(dto(d))),
        Checked::Unchanged => (SystemDirectoryOutcome::Unchanged, None, None),
        Checked::Unreachable => (SystemDirectoryOutcome::Unreachable, None, None),
        Checked::Rejected(e) => (SystemDirectoryOutcome::Rejected, Some(e.to_string()), None),
    };
    SystemDirectoryCheckDto {
        outcome,
        reason,
        directory,
    }
}

/// Nguồn của bản dựng này: `production`, `thu` hoặc `khong` (giao diện hiện biểu ngữ khi là `thu`).
#[flutter_rust_bridge::frb(sync)]
#[must_use]
pub fn system_directory_source() -> String {
    source_name(NGUON, selected().is_some()).to_owned()
}

fn source_name(nguon: Option<&str>, has_feed: bool) -> &'static str {
    match (nguon, has_feed) {
        (Some("thu"), true) => "thu",
        (None, true) => "production",
        _ => "khong",
    }
}

/// Bản đang giữ (hoặc bản mang theo bộ cài khi chưa có/hỏng). Không mạng. `None` ⇒ chưa có danh bạ hệ thống.
#[must_use]
pub fn system_directory_current(dir: String) -> Option<SystemDirectoryDto> {
    let f = selected()?;
    store_of(dir, &f).current(None).map(dto)
}

/// Một lượt kiểm (E1 `signed_feed`: một GET tới máy chủ phát, thời hạn 15 giây). Không có nguồn ⇒ không gọi mạng.
#[must_use]
pub fn system_directory_check(dir: String) -> SystemDirectoryCheckDto {
    let Some(f) = selected() else {
        return SystemDirectoryCheckDto {
            outcome: SystemDirectoryOutcome::NoSource,
            reason: None,
            directory: None,
        };
    };
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else {
        return outcome(Checked::Unreachable);
    };
    let store = store_of(dir, &f);
    outcome(rt.block_on(feed::check(&store, &f)))
}

impl DirectoryHandle {
    /// Ghi bản danh bạ hệ thống đang giữ vào kho và ghép với mục của gói cũ. `true` ⇒ kho đổi, giao diện tải lại. Không mạng.
    ///
    /// Gọi khi mở kho, có bản mới, sau khi cài gói, đồng bộ hoặc khôi phục. Nội dung luôn đọc từ bản đã kiểm chữ ký trên đĩa, không nhận
    /// từ giao diện. Đọc xong mới khoá kho (đọc có thể chờ khoá tệp 2 giây); các lượt nối tiếp nhau nên lượt đọc bản cũ không ghi đè bản mới.
    pub fn apply_system_directory(&self, dir: String) -> ApiResult<bool> {
        let _turn = self
            .applying
            .lock()
            .map_err(|_| ApiError::new("internal.poisoned", "lượt ghép danh bạ trước bị hỏng"))?;
        let Some(d) = selected().and_then(|f| store_of(dir, &f).current(None)) else {
            return Ok(false);
        };
        Ok(self.lock()?.apply_system_directory(&d)?)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use tmylink_core::directory::Rejected;

    #[test]
    fn chon_nguon_theo_bien_dung() {
        assert_eq!(selected_for(Some("thu")).map(|f| f.url), Some(feed::STAGING.url));
        assert!(
            selected_for(Some("production")).is_none(),
            "giá trị lạ không thành production"
        );
        assert_eq!(selected_for(None).map(|f| f.url), feed::PRODUCTION.map(|f| f.url));
        assert_eq!(source_name(Some("thu"), true), "thu");
        assert_eq!(source_name(None, true), "production");
        assert_eq!(source_name(None, false), "khong");
        assert_eq!(source_name(Some("x"), false), "khong");
    }

    #[test]
    fn khong_nguon_thi_khong_goi_mang() {
        if selected().is_some() {
            return;
        }
        let d = tempfile::tempdir().unwrap();
        let p = d.path().to_string_lossy().into_owned();
        assert_eq!(system_directory_current(p.clone()), None);
        let c = system_directory_check(p);
        assert_eq!(c.outcome, SystemDirectoryOutcome::NoSource);
        assert!(c.directory.is_none());
    }

    #[test]
    fn bo_vi_ly_do_tieng_viet() {
        let c = outcome(Checked::Rejected(Rejected::BadSignature));
        assert_eq!(c.outcome, SystemDirectoryOutcome::Rejected);
        assert_eq!(c.reason.as_deref(), Some("chữ ký không khớp khoá nào đã ghim"));
    }
}
