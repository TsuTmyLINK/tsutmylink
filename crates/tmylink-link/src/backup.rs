//! Sao lưu `.tsubak` (P7, ADR-0010, `LOCAL_SYNC.md` mục 9): mọi bản ghi đồng bộ của kho lõi đóng trong MỘT tệp do
//! người dùng chọn nơi lưu, mã hoá mặc định BẬT (`tsulink::tsubak`: XChaCha20-Poly1305 secretstream, Argon2id).
//!
//! - Nội dung (định dạng mở, đọc được bằng mọi trình giải nén khi người dùng chủ động tắt mã hoá):
//!   `data/<bảng>.json` = mảng [`Change`] của từng bảng nội dung (gồm bia mộ, tăng dần theo HLC) và
//!   [`AUDIT_PATH`] = mảng [`AuditEntry`]. Bảng riêng thiết bị (`packs`, `monitor_checks`, `danhba_*`, `meta`, `sync_*`) KHÔNG
//!   vào bản sao lưu - giống đồng bộ.
//! - Khôi phục = hợp theo LWW qua `Store::restore` (cùng đường kiểm với đồng bộ): bản cục bộ mới hơn được giữ, bia
//!   mộ không bị làm sống lại, lặp lại không tạo bản sao; kho giữ mã nút của chính nó (ADR-0004 mục 4.7).
//! - Khác `schema_version` ⇒ từ chối (luật L5); riêng v4/v5/v6 ⇒ v7 nâng tự động: v4 ⇒ v5 chỉ thêm trường văn bản rỗng
//!   (ADR-0015), v5 ⇒ v6 đổi độ ưu tiên "Khẩn" cũ (2) thành độ khẩn "Khẩn" (1) (ADR-0016 mục 2.1),
//!   v6 ⇒ v7 không đổi bản ghi nào (chỉ thêm bảng riêng thiết bị `danhba_*`, ADR-0019 mục 2.4).

use std::collections::BTreeSet;

use tmylink_core::store::SCHEMA_VERSION;
use tmylink_core::{AuditEntry, Change, Entity, Store};
use tsulink::tsubak::{self, Entry};

use crate::APP_ID;

/// Đường dẫn nhật ký thao tác trong bản sao lưu.
pub const AUDIT_PATH: &str = "data/audit_log.json";

/// Đường dẫn tệp của một bảng nội dung trong bản sao lưu.
#[must_use]
pub fn entity_path(entity: Entity) -> String {
    format!("data/{}.json", entity.table())
}

/// Lỗi sao lưu/khôi phục.
#[derive(Debug)]
pub enum BackupError {
    /// Lỗi khuôn `.tsubak` / mật khẩu (từ tsulink).
    Link(tsulink::Error),
    /// Lỗi kho lõi (CSDL, bản ghi không hợp lệ, lệch đồng hồ...).
    Core(tmylink_core::Error),
    /// Bản sao lưu của phiên bản lược đồ khác.
    SchemaMismatch {
        /// Lược đồ ghi trong bản sao lưu.
        backup: u32,
        /// Lược đồ của app này.
        local: u32,
    },
    /// Nội dung bên trong không đúng khuôn của app (tệp lạ, JSON sai, bản ghi sai bảng).
    Format(&'static str),
}

impl std::fmt::Display for BackupError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Link(e) => write!(f, "{e}"),
            Self::Core(e) => write!(f, "{e}"),
            Self::SchemaMismatch { backup, local } => {
                write!(f, "bản sao lưu lược đồ {backup}, app lược đồ {local}")
            }
            Self::Format(w) => write!(f, "bản sao lưu sai khuôn: {w}"),
        }
    }
}

impl std::error::Error for BackupError {}

impl From<tsulink::Error> for BackupError {
    fn from(e: tsulink::Error) -> Self {
        Self::Link(e)
    }
}

/// tsulink 0.11 tách crate `tsubak` (lỗi riêng); đổi về `tsulink::Error` để giữ nguyên mã `code()`/`detail()` và
/// cách FFI ánh xạ lỗi sao lưu.
impl From<tsubak::Error> for BackupError {
    fn from(e: tsubak::Error) -> Self {
        Self::Link(e.into())
    }
}

impl From<tmylink_core::Error> for BackupError {
    fn from(e: tmylink_core::Error) -> Self {
        Self::Core(e)
    }
}

fn local_schema() -> u32 {
    u32::try_from(SCHEMA_VERSION).unwrap_or(u32::MAX)
}

/// Số liệu của một bản sao lưu vừa tạo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ExportSummary {
    /// Bản ghi còn sống.
    pub records: usize,
    /// Bia mộ.
    pub tombstones: usize,
    /// Dòng nhật ký thao tác.
    pub audit: usize,
}

/// Tạo `.tsubak` trong bộ nhớ từ kho. `password` = `None` ⇒ KHÔNG mã hoá (chỉ khi người dùng chủ động tắt);
/// mật khẩu ngắn hơn [`tsubak::MIN_PASSWORD_LENGTH`] ký tự ⇒ `tsulink::Error::WeakPassword`. `now` = giây Unix.
pub fn export_backup(
    store: &Store,
    password: Option<&str>,
    now: u64,
) -> Result<(Vec<u8>, ExportSummary), BackupError> {
    let mut summary = ExportSummary::default();
    let mut entries = Vec::with_capacity(Entity::ALL.len() + 1);
    for e in Entity::ALL {
        let rows = store.all_changes(e)?;
        let dead = rows.iter().filter(|c| c.deleted).count();
        summary.tombstones += dead;
        summary.records += rows.len() - dead;
        entries.push(Entry {
            path: entity_path(e),
            data: serde_json::to_vec(&rows).map_err(|_| BackupError::Format("json"))?,
        });
    }
    let audit = store.all_audit()?;
    summary.audit = audit.len();
    entries.push(Entry {
        path: AUDIT_PATH.to_owned(),
        data: serde_json::to_vec(&audit).map_err(|_| BackupError::Format("json"))?,
    });
    let bytes = tsubak::export(APP_ID, local_schema(), &entries, password, now)?;
    Ok((bytes, summary))
}

/// Thông tin đọc được TRƯỚC khi hỏi mật khẩu.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackupInfo {
    /// Có cần mật khẩu không.
    pub encrypted: bool,
    /// Lược đồ (chỉ biết khi không mã hoá).
    pub schema_version: Option<u32>,
}

/// Đọc phần công khai của `.tsubak`: tệp của app khác ⇒ `Fault::WrongApp`; không mã hoá mà khác lược đồ ⇒
/// [`BackupError::SchemaMismatch`] ngay (khỏi hỏi gì thêm).
pub fn inspect_backup(bytes: &[u8]) -> Result<BackupInfo, BackupError> {
    let info = tsubak::inspect(bytes)?;
    if info.app != APP_ID {
        return Err(tsulink::Error::Backup(tsubak::Fault::WrongApp).into());
    }
    if let Some(v) = info.schema_version {
        check_schema(v)?;
    }
    Ok(BackupInfo {
        encrypted: info.encrypted,
        schema_version: info.schema_version,
    })
}

/// Lược đồ cũ còn nâng được lên lược đồ hiện hành khi khôi phục (ADR-0015 mục 2.1 điểm 2, ADR-0016 mục 2.1).
const UPGRADABLE_SCHEMAS: [u32; 3] = [4, 5, 6];

/// Trường văn bản thêm ở lược đồ v5 (`0005_giao_viec.sql`): bản sao lưu v4 không có, khôi phục điền rỗng.
const V5_DOCUMENT_FIELDS: [&str; 4] = ["leader", "co_departments", "expected_output", "remark"];

fn check_schema(backup: u32) -> Result<(), BackupError> {
    let local = local_schema();
    if backup == local || (UPGRADABLE_SCHEMAS.contains(&backup) && local == 7) {
        Ok(())
    } else {
        Err(BackupError::SchemaMismatch { backup, local })
    }
}

/// Nâng bản ghi văn bản của bản sao lưu v4: chỉ THÊM các trường v5 (rỗng). Bản ghi đã có trường v5 ⇒ không phải bản v4 thật ⇒ từ chối.
/// Số trường còn lại được kiểm như mọi bản ghi khác ở đường áp của lõi.
fn upgrade_v4(changes: &mut [Change]) -> Result<(), BackupError> {
    for c in changes
        .iter_mut()
        .filter(|c| c.entity == Entity::Document && !c.deleted)
    {
        for f in V5_DOCUMENT_FIELDS {
            if c.fields.contains_key(f) {
                return Err(BackupError::Format("bản ghi"));
            }
            c.fields
                .insert(f.to_owned(), serde_json::Value::String(String::new()));
        }
    }
    Ok(())
}

/// Nâng bản ghi văn bản v4/v5 lên v6: độ ưu tiên cũ Thường/Cao/Khẩn (0/1/2) ⇒ độ khẩn theo NHÃN, Cao và Khẩn đều thành
/// Khẩn (1) - không tự nâng lên Hoả tốc (cùng luật `0006_dinh_kem_do_khan.sql`). Giá trị lạ để nguyên cho đường kiểm của lõi.
fn upgrade_v5(changes: &mut [Change]) {
    for c in changes
        .iter_mut()
        .filter(|c| c.entity == Entity::Document && !c.deleted)
    {
        if let Some(p) = c.fields.get_mut("priority")
            && p.as_i64() == Some(2)
        {
            *p = serde_json::Value::from(1);
        }
    }
}

/// Kết quả khôi phục.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RestoreReport {
    /// Bản ghi đã ghi (mới hơn bản trên máy, hoặc máy chưa có).
    pub applied: usize,
    /// Bản ghi bỏ qua (máy đang có bản mới hơn hoặc trùng).
    pub skipped: usize,
    /// Dòng nhật ký thao tác mới thêm.
    pub audit_added: usize,
}

/// Bản sao lưu đã mở + kiểm khuôn, chưa ghi vào kho.
#[derive(Debug)]
pub struct ParsedBackup {
    /// Mọi bản ghi (đúng bảng theo tệp chứa nó).
    pub changes: Vec<Change>,
    /// Nhật ký thao tác.
    pub audit: Vec<AuditEntry>,
}

/// Mở `.tsubak` (kiểm toàn vẹn từng tệp, mật khẩu, app, lược đồ) và phân tích nội dung - không chạm kho.
pub fn parse_backup(bytes: &[u8], password: Option<&str>) -> Result<ParsedBackup, BackupError> {
    let backup = tsubak::import(bytes, APP_ID, password)?;
    let schema = backup.manifest.schema_version;
    check_schema(schema)?;
    let mut changes = Vec::new();
    let mut audit = None;
    let mut seen = BTreeSet::new();
    for entry in backup.entries {
        if entry.path == AUDIT_PATH {
            audit = Some(
                serde_json::from_slice::<Vec<AuditEntry>>(&entry.data)
                    .map_err(|_| BackupError::Format("nhật ký thao tác"))?,
            );
            continue;
        }
        let entity = Entity::ALL
            .into_iter()
            .find(|e| entity_path(*e) == entry.path)
            .ok_or(BackupError::Format("tệp lạ"))?;
        seen.insert(entity.table());
        let rows: Vec<Change> =
            serde_json::from_slice(&entry.data).map_err(|_| BackupError::Format("bản ghi"))?;
        if rows.iter().any(|c| c.entity != entity) {
            return Err(BackupError::Format("bản ghi sai bảng"));
        }
        changes.extend(rows);
    }
    // Bản sao lưu do app tạo luôn có đủ mọi bảng + nhật ký: thiếu ⇒ không phải bản của app này (hoặc bị cắt).
    if seen.len() != Entity::ALL.len() {
        return Err(BackupError::Format("thiếu bảng"));
    }
    let audit = audit.ok_or(BackupError::Format("thiếu nhật ký thao tác"))?;
    if schema == 4 {
        upgrade_v4(&mut changes)?;
    }
    if schema < 6 {
        upgrade_v5(&mut changes);
    }
    Ok(ParsedBackup { changes, audit })
}

/// Khôi phục `.tsubak` vào kho: [`parse_backup`] rồi `Store::restore` trong MỘT giao dịch (lỗi ⇒ kho không đổi).
pub fn restore_backup(
    store: &mut Store,
    bytes: &[u8],
    password: Option<&str>,
) -> Result<RestoreReport, BackupError> {
    let parsed = parse_backup(bytes, password)?;
    let (r, audit_added) = store.restore(&parsed.changes, &parsed.audit)?;
    Ok(RestoreReport {
        applied: r.applied,
        skipped: r.skipped,
        audit_added,
    })
}
