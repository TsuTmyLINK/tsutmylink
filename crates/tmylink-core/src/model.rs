//! Mô hình dữ liệu lược đồ v1 (ADR-0004 mục 3). Mỗi loại bản ghi đồng bộ có: `id` (UUIDv7), `hlc`, `deleted`
//! (bia mộ), `created_ms`, `updated_ms` + các cột nội dung khai trong [`Entity::columns`].

use std::fmt;
use std::str::FromStr;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::error::{Error, Invalid, Result};

/// Loại bản ghi đồng bộ.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Entity {
    /// Đơn vị (UBND xã/phường).
    Unit,
    /// Nhóm hệ thống (Bộ/ngành/tỉnh/SSO).
    Group,
    /// Hệ thống trong danh bạ.
    System,
    /// Văn bản đến/đi.
    Document,
    /// Nhắc việc.
    Reminder,
    /// Ghi chú.
    Note,
    /// Cài đặt đồng bộ (khoá = `id`).
    Setting,
}

/// Kiểu cột nội dung.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Chuỗi, rỗng được.
    Text,
    /// Chuỗi bắt buộc khác rỗng.
    RequiredText,
    /// Chuỗi hoặc NULL (tham chiếu, ngày).
    OptText,
    /// Số nguyên.
    Int,
    /// Đúng/sai (0/1).
    Bool,
}

/// Một cột nội dung: tên, kiểu, độ dài tối đa (ký tự).
#[derive(Debug, Clone, Copy)]
pub struct Column {
    /// Tên cột (cũng là tên trường JSON).
    pub name: &'static str,
    /// Kiểu.
    pub kind: Kind,
    /// Độ dài tối đa (ký tự Unicode) với chuỗi; 0 với số.
    pub max: usize,
}

const fn col(name: &'static str, kind: Kind, max: usize) -> Column {
    Column { name, kind, max }
}

const NAME: usize = 200;
const SHORT: usize = 100;
const LONG: usize = 4000;
const ID: usize = 36;
const DATE: usize = 10;
/// 8 máy chủ x 253 ký tự + dấu cách.
const MONITOR_HOSTS: usize = 2100;

impl Entity {
    /// Mọi loại, theo thứ tự áp dụng khi đồng bộ (cha trước con).
    pub const ALL: [Self; 7] = [
        Self::Unit,
        Self::Group,
        Self::System,
        Self::Document,
        Self::Reminder,
        Self::Note,
        Self::Setting,
    ];

    /// Tên bảng SQLite.
    #[must_use]
    pub fn table(self) -> &'static str {
        match self {
            Self::Unit => "units",
            Self::Group => "groups",
            Self::System => "systems",
            Self::Document => "documents",
            Self::Reminder => "reminders",
            Self::Note => "notes",
            Self::Setting => "settings",
        }
    }

    /// Cột nội dung (không gồm cột hệ thống).
    #[must_use]
    pub fn columns(self) -> &'static [Column] {
        use Kind::{Bool, Int, OptText, RequiredText, Text};
        match self {
            Self::Unit => {
                const {
                    &[
                        col("name", RequiredText, NAME),
                        col("code", Text, SHORT),
                        col("province", Text, SHORT),
                        col("note", Text, LONG),
                    ]
                }
            }
            Self::Group => {
                const {
                    &[
                        col("unit_id", OptText, ID),
                        col("name", RequiredText, NAME),
                        col("icon", Text, SHORT),
                        col("sort_order", Int, 0),
                    ]
                }
            }
            Self::System => {
                const {
                    &[
                        col("group_id", OptText, ID),
                        col("name", RequiredText, NAME),
                        col("url", RequiredText, 2048),
                        col("description", Text, LONG),
                        col("sso", Bool, 0),
                        col("pack_id", OptText, SHORT),
                        col("sort_order", Int, 0),
                        col("pinned", Bool, 0),
                        col("monitor", Bool, 0),
                        col("monitor_hosts", Text, MONITOR_HOSTS),
                    ]
                }
            }
            Self::Document => {
                const {
                    &[
                        col("direction", RequiredText, 8),
                        col("number", Text, SHORT),
                        col("issued_on", OptText, DATE),
                        col("received_on", OptText, DATE),
                        col("issuer", Text, NAME),
                        col("summary", RequiredText, LONG),
                        col("assignee", Text, NAME),
                        col("department", Text, NAME),
                        col("due_on", OptText, DATE),
                        col("status", RequiredText, 16),
                        col("priority", Int, 0),
                        col("done_on", OptText, DATE),
                    ]
                }
            }
            Self::Reminder => {
                const {
                    &[
                        col("document_id", OptText, ID),
                        col("title", RequiredText, NAME),
                        col("remind_at_ms", Int, 0),
                        col("done", Bool, 0),
                    ]
                }
            }
            Self::Note => {
                const {
                    &[
                        col("document_id", OptText, ID),
                        col("system_id", OptText, ID),
                        col("body", RequiredText, LONG),
                    ]
                }
            }
            Self::Setting => const { &[col("value", Text, LONG)] },
        }
    }

    /// Bảng có chỉ mục FTS5 đi kèm.
    #[must_use]
    pub fn fts_table(self) -> Option<&'static str> {
        match self {
            Self::Document => Some("documents_fts"),
            Self::System => Some("systems_fts"),
            _ => None,
        }
    }

    /// Cột đưa vào chỉ mục tìm kiếm.
    #[must_use]
    pub fn fts_columns(self) -> &'static [&'static str] {
        match self {
            Self::Document => &["number", "summary", "issuer", "assignee", "department"],
            Self::System => &["name", "description", "url"],
            _ => &[],
        }
    }

    /// Tìm theo tên (dùng khi nhận thay đổi đồng bộ).
    pub fn from_name(s: &str) -> Result<Self> {
        Self::ALL
            .into_iter()
            .find(|e| e.table() == s)
            .ok_or(Error::InvalidChange("entity"))
    }
}

/// Nội dung một loại bản ghi. Tên trường serde PHẢI trùng [`Entity::columns`] (có test khẳng định).
pub trait Content: Serialize + DeserializeOwned + Clone {
    /// Loại bản ghi.
    const ENTITY: Entity;
    /// Kiểm nghiệp vụ ngoài độ dài/kiểu (vd. URL chỉ `https://`).
    fn check(&self) -> Result<()> {
        Ok(())
    }
    /// Các trường tham chiếu `(tên cột, loại đích, giá trị)` để kiểm bản ghi đích còn tồn tại khi ghi cục bộ.
    fn references(&self) -> Vec<(&'static str, Entity, &str)> {
        Vec::new()
    }
}

/// Bản ghi đã lưu: siêu dữ liệu + nội dung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored<T> {
    /// UUIDv7 (chuỗi).
    pub id: String,
    /// HLC của lần ghi cuối.
    pub hlc: String,
    /// Mili giây Unix khi tạo.
    pub created_ms: i64,
    /// Mili giây Unix lần sửa cuối.
    pub updated_ms: i64,
    /// Nội dung.
    pub data: T,
}

/// Ngày dương lịch `YYYY-MM-DD` (không múi giờ - giao diện quyết định "hôm nay" theo giờ địa phương).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct CivilDate {
    year: u16,
    month: u8,
    day: u8,
}

impl CivilDate {
    /// Tạo ngày, kiểm hợp lệ (năm 1900-9999, năm nhuận).
    pub fn new(year: u16, month: u8, day: u8) -> Result<Self> {
        let leap = (year.is_multiple_of(4) && !year.is_multiple_of(100)) || year.is_multiple_of(400);
        let days = match month {
            1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
            4 | 6 | 9 | 11 => 30,
            2 if leap => 29,
            2 => 28,
            _ => 0,
        };
        if !(1900..=9999).contains(&year) || day == 0 || day > days {
            return Err(Error::invalid("date", Invalid::Format));
        }
        Ok(Self { year, month, day })
    }

    /// Năm, tháng, ngày.
    #[must_use]
    pub fn ymd(self) -> (u16, u8, u8) {
        (self.year, self.month, self.day)
    }
}

impl fmt::Display for CivilDate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }
}

impl FromStr for CivilDate {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        let b = s.as_bytes();
        let bad = || Error::invalid("date", Invalid::Format);
        if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
            return Err(bad());
        }
        let num = |r: std::ops::Range<usize>| -> Result<u16> {
            let p = &s[r];
            if !p.bytes().all(|c| c.is_ascii_digit()) {
                return Err(bad());
            }
            p.parse().map_err(|_| bad())
        };
        let (y, m, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
        Self::new(
            y,
            u8::try_from(m).map_err(|_| bad())?,
            u8::try_from(d).map_err(|_| bad())?,
        )
    }
}

impl Serialize for CivilDate {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for CivilDate {
    fn deserialize<D: Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
        let s = String::deserialize(d)?;
        s.parse().map_err(serde::de::Error::custom)
    }
}

/// Đơn vị.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Unit {
    /// Tên đơn vị.
    pub name: String,
    /// Mã đơn vị (mã ĐVHC nếu có).
    pub code: String,
    /// Tỉnh/thành.
    pub province: String,
    /// Ghi chú.
    pub note: String,
}

impl Content for Unit {
    const ENTITY: Entity = Entity::Unit;
}

/// Nhóm hệ thống.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Group {
    /// Đơn vị sở hữu (nếu có).
    pub unit_id: Option<String>,
    /// Tên nhóm.
    pub name: String,
    /// Tên biểu tượng (bộ biểu tượng của app).
    pub icon: String,
    /// Thứ tự hiển thị.
    pub sort_order: i64,
}

impl Content for Group {
    const ENTITY: Entity = Entity::Group;
    fn references(&self) -> Vec<(&'static str, Entity, &str)> {
        self.unit_id
            .as_deref()
            .map(|v| ("unit_id", Entity::Unit, v))
            .into_iter()
            .collect()
    }
}

/// Hệ thống trong danh bạ.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct System {
    /// Nhóm (nếu có).
    pub group_id: Option<String>,
    /// Tên hiển thị.
    pub name: String,
    /// Địa chỉ - chỉ `https://` (THREAT_MODEL T8).
    pub url: String,
    /// Mô tả.
    pub description: String,
    /// Đăng nhập qua SSO tỉnh.
    pub sso: bool,
    /// Gói cấu hình đơn vị quản lý mục này (P3); `None` = người dùng tự thêm.
    pub pack_id: Option<String>,
    /// Thứ tự hiển thị.
    pub sort_order: i64,
    /// Ghim lên đầu.
    pub pinned: bool,
    /// Bật giám sát truy cập (P3).
    pub monitor: bool,
    /// Máy chủ khác giám sát được phép theo khi chuyển hướng (vd. SSO), cách nhau bởi dấu cách; rỗng = chỉ máy chủ
    /// của `url`.
    pub monitor_hosts: String,
}

impl System {
    /// Danh sách máy chủ phụ của giám sát.
    pub fn monitor_host_list(&self) -> impl Iterator<Item = &str> {
        self.monitor_hosts.split(' ').filter(|h| !h.is_empty())
    }
}

impl Content for System {
    const ENTITY: Entity = Entity::System;
    fn check(&self) -> Result<()> {
        check_https_url(&self.url)?;
        let hosts: Vec<&str> = self.monitor_host_list().collect();
        if hosts.len() > crate::pack::MAX_MONITOR_HOSTS || !hosts.iter().all(|h| crate::pack::is_host(h)) {
            return Err(Error::invalid("monitor_hosts", Invalid::Format));
        }
        Ok(())
    }
    fn references(&self) -> Vec<(&'static str, Entity, &str)> {
        self.group_id
            .as_deref()
            .map(|v| ("group_id", Entity::Group, v))
            .into_iter()
            .collect()
    }
}

/// Kiểm URL hệ thống: `https://<máy chủ>` không thông tin đăng nhập, không khoảng trắng/ký tự điều khiển.
pub fn check_https_url(url: &str) -> Result<()> {
    let bad = || Error::invalid("url", Invalid::Format);
    let rest = url.strip_prefix("https://").ok_or_else(bad)?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority.rsplit_once(':').map_or(authority, |(h, port)| {
        if port.bytes().all(|b| b.is_ascii_digit()) && !port.is_empty() {
            h
        } else {
            authority
        }
    });
    let host_ok = !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        && !host.starts_with(['.', '-'])
        && !host.ends_with(['.', '-']);
    if !host_ok || authority.contains('@') || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(bad());
    }
    Ok(())
}

/// Hướng văn bản.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    /// Văn bản đến.
    #[default]
    Incoming,
    /// Văn bản đi.
    Outgoing,
}

/// Trạng thái xử lý văn bản. "Quá hạn" không lưu - tính từ `due_on` và ngày hôm nay.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// Mới nhận/mới tạo.
    #[default]
    New,
    /// Đang xử lý.
    InProgress,
    /// Đã xong.
    Done,
    /// Huỷ/không xử lý.
    Cancelled,
}

impl Status {
    /// Tên lưu trong CSDL.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::New => "new",
            Self::InProgress => "in_progress",
            Self::Done => "done",
            Self::Cancelled => "cancelled",
        }
    }
}

impl Direction {
    /// Tên lưu trong CSDL.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Incoming => "incoming",
            Self::Outgoing => "outgoing",
        }
    }
}

/// Văn bản đến/đi - CHỈ thông tin quản lý, không nội dung/tệp văn bản (PLAN mục 5, THREAT_MODEL T12).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Document {
    /// Đến/đi.
    pub direction: Direction,
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày ban hành.
    pub issued_on: Option<CivilDate>,
    /// Ngày nhận (văn bản đến).
    pub received_on: Option<CivilDate>,
    /// Cơ quan ban hành / nơi nhận.
    pub issuer: String,
    /// Trích yếu do người dùng nhập.
    pub summary: String,
    /// Người xử lý.
    pub assignee: String,
    /// Bộ phận xử lý.
    pub department: String,
    /// Hạn xử lý.
    pub due_on: Option<CivilDate>,
    /// Trạng thái.
    pub status: Status,
    /// Độ ưu tiên: 0 thường, 1 cao, 2 khẩn.
    pub priority: i64,
    /// Ngày xong.
    pub done_on: Option<CivilDate>,
}

impl Content for Document {
    const ENTITY: Entity = Entity::Document;
    fn check(&self) -> Result<()> {
        if !(0..=2).contains(&self.priority) {
            return Err(Error::invalid("priority", Invalid::OutOfRange));
        }
        // Ngày nhận / hạn / ngày xong không được trước ngày ban hành (P5: biểu mẫu + nhập tệp báo theo trường).
        if let Some(issued) = self.issued_on {
            for (field, date) in [
                ("received_on", self.received_on),
                ("due_on", self.due_on),
                ("done_on", self.done_on),
            ] {
                if date.is_some_and(|d| d < issued) {
                    return Err(Error::invalid(field, Invalid::OutOfRange));
                }
            }
        }
        Ok(())
    }
}

/// Nhắc việc.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Reminder {
    /// Văn bản liên quan (nếu có).
    pub document_id: Option<String>,
    /// Nội dung nhắc.
    pub title: String,
    /// Thời điểm nhắc (mili giây Unix).
    pub remind_at_ms: i64,
    /// Đã xong.
    pub done: bool,
}

impl Content for Reminder {
    const ENTITY: Entity = Entity::Reminder;
    fn references(&self) -> Vec<(&'static str, Entity, &str)> {
        self.document_id
            .as_deref()
            .map(|v| ("document_id", Entity::Document, v))
            .into_iter()
            .collect()
    }
}

/// Ghi chú gắn văn bản hoặc hệ thống (hoặc đứng riêng).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Note {
    /// Văn bản liên quan.
    pub document_id: Option<String>,
    /// Hệ thống liên quan.
    pub system_id: Option<String>,
    /// Nội dung.
    pub body: String,
}

impl Content for Note {
    const ENTITY: Entity = Entity::Note;
    fn references(&self) -> Vec<(&'static str, Entity, &str)> {
        let mut r = Vec::new();
        if let Some(v) = self.document_id.as_deref() {
            r.push(("document_id", Entity::Document, v));
        }
        if let Some(v) = self.system_id.as_deref() {
            r.push(("system_id", Entity::System, v));
        }
        r
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn keys<T: Serialize>(v: &T) -> Vec<String> {
        match serde_json::to_value(v).unwrap() {
            Value::Object(m) => m.keys().cloned().collect(),
            _ => unreachable!(),
        }
    }

    fn cols(e: Entity) -> Vec<String> {
        let mut c: Vec<String> = e.columns().iter().map(|c| c.name.to_owned()).collect();
        c.sort();
        c
    }

    #[test]
    fn serde_fields_match_columns() {
        let sorted = |mut v: Vec<String>| {
            v.sort();
            v
        };
        assert_eq!(sorted(keys(&Unit::default())), cols(Entity::Unit));
        assert_eq!(sorted(keys(&Group::default())), cols(Entity::Group));
        assert_eq!(sorted(keys(&System::default())), cols(Entity::System));
        assert_eq!(sorted(keys(&Document::default())), cols(Entity::Document));
        assert_eq!(sorted(keys(&Reminder::default())), cols(Entity::Reminder));
        assert_eq!(sorted(keys(&Note::default())), cols(Entity::Note));
        for e in Entity::ALL {
            assert_eq!(Entity::from_name(e.table()).unwrap(), e);
            for f in e.fts_columns() {
                assert!(e.columns().iter().any(|c| c.name == *f));
            }
        }
        assert!(Entity::from_name("sqlite_schema").is_err());
    }

    #[test]
    fn civil_date() {
        assert_eq!(
            "2026-02-28".parse::<CivilDate>().unwrap().to_string(),
            "2026-02-28"
        );
        assert!("2024-02-29".parse::<CivilDate>().is_ok());
        assert!("1900-02-29".parse::<CivilDate>().is_err());
        assert!("2000-02-29".parse::<CivilDate>().is_ok());
        for bad in [
            "2026-2-28",
            "2026-13-01",
            "2026-04-31",
            "2026-00-10",
            "1899-12-31",
            "2026/01/01",
            "+026-01-01",
        ] {
            assert!(bad.parse::<CivilDate>().is_err(), "{bad}");
        }
        let d = CivilDate::new(2026, 12, 2).unwrap();
        assert_eq!(serde_json::to_string(&d).unwrap(), "\"2026-12-02\"");
        assert_eq!(serde_json::from_str::<CivilDate>("\"2026-12-02\"").unwrap(), d);
        assert!(serde_json::from_str::<CivilDate>("\"2026-12-32\"").is_err());
        assert!(CivilDate::new(2026, 1, 1).unwrap() < d);
    }

    #[test]
    fn https_only() {
        for ok in [
            "https://dvc.angiang.gov.vn",
            "https://a.b:8443/x?y#z",
            "https://sso.example.vn/",
        ] {
            check_https_url(ok).unwrap();
        }
        for bad in [
            "http://a.vn",
            "javascript:alert(1)",
            "https://",
            "https://u:p@a.vn",
            "https://a .vn",
            "https://a.vn/\n",
            "intent://x",
            "file:///c",
            "https://-a.vn",
            "https://a.vn.",
            "https://a_b.vn",
        ] {
            assert!(check_https_url(bad).is_err(), "{bad}");
        }
        assert!(
            System {
                url: "http://x.vn".into(),
                ..System::default()
            }
            .check()
            .is_err()
        );
        assert!(
            Document {
                priority: 3,
                ..Document::default()
            }
            .check()
            .is_err()
        );
        let d = |s: &str| Some(s.parse::<CivilDate>().unwrap());
        let doc = Document {
            issued_on: d("2026-12-02"),
            received_on: d("2026-12-02"),
            due_on: d("2026-12-10"),
            done_on: d("2026-12-03"),
            ..Document::default()
        };
        doc.check().unwrap();
        for (field, bad) in [
            (
                "received_on",
                Document {
                    received_on: d("2026-12-01"),
                    ..doc.clone()
                },
            ),
            (
                "due_on",
                Document {
                    due_on: d("2026-11-30"),
                    ..doc.clone()
                },
            ),
            (
                "done_on",
                Document {
                    done_on: d("2026-01-01"),
                    ..doc.clone()
                },
            ),
        ] {
            match bad.check() {
                Err(Error::Invalid {
                    field: f,
                    reason: Invalid::OutOfRange,
                }) => assert_eq!(f, field),
                other => panic!("{field}: {other:?}"),
            }
        }
        Document {
            issued_on: None,
            ..doc.clone()
        }
        .check()
        .unwrap();
        assert_eq!(Status::InProgress.as_str(), "in_progress");
        assert_eq!(Direction::Outgoing.as_str(), "outgoing");
    }
}
