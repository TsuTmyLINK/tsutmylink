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
//!   v6 ⇒ v7 không đổi bản ghi nào (chỉ thêm bảng riêng thiết bị `danhba_*`, ADR-0019 mục 2.4), v7 ⇒ v8 không có
//!   `data/attachments.json` = không có tệp đính kèm (ADR-0021).
//! - Lược đồ 8 (ADR-0021 mục 2.3): nội dung tệp đính kèm ở `dinh-kem/<sha256>` (một mục cho mỗi nội dung, không lặp). Khi
//!   khôi phục, nội dung đi lại qua `Store::receive_attachment_content` (khớp bản ghi sống + bộ kiểm ADR-0017); mục không
//!   khớp hoặc bị từ chối ⇒ bỏ qua và đếm, không làm trượt cả bản sao lưu. Tệp lớn: [`export_backup_file`] /
//!   [`restore_backup_file`] đọc/ghi theo luồng (bộ nhớ không tỉ lệ cỡ bản sao lưu).

use std::collections::BTreeSet;

use tmylink_core::attachment::{MAX_FILE_BYTES, Received};
use tmylink_core::store::SCHEMA_VERSION;
use tmylink_core::{AuditEntry, Change, Entity, Store};
use tsulink::tsubak::{self, Control, Entry, EntryInfo, Input, Sink};

use crate::APP_ID;

/// Đường dẫn nhật ký thao tác trong bản sao lưu.
pub const AUDIT_PATH: &str = "data/audit_log.json";

/// Thư mục nội dung tệp đính kèm trong `.tsubak` (lược đồ 8).
pub const ATTACHMENT_DIR: &str = "dinh-kem/";

/// Lược đồ bắt đầu có bảng tệp đính kèm.
const ATTACHMENT_SCHEMA: u32 = 8;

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
    /// Nội dung tệp đính kèm (mục `dinh-kem/`).
    pub files: usize,
}

fn data_entries(store: &Store, summary: &mut ExportSummary) -> Result<Vec<Entry>, BackupError> {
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
    Ok(entries)
}

/// `(SHA-256, mã tệp)` của mỗi nội dung tệp đính kèm có trên máy, không lặp nội dung.
fn attachment_contents(store: &Store) -> Result<Vec<(String, String)>, BackupError> {
    let mut seen = BTreeSet::new();
    Ok(store
        .all_attachments()?
        .into_iter()
        .filter(|a| a.has_content && seen.insert(a.sha256.clone()))
        .map(|a| (a.sha256, a.id))
        .collect())
}

/// Tạo `.tsubak` trong bộ nhớ từ kho. `password` = `None` ⇒ KHÔNG mã hoá (chỉ khi người dùng chủ động tắt);
/// mật khẩu ngắn hơn [`tsubak::MIN_PASSWORD_LENGTH`] ký tự ⇒ `tsulink::Error::WeakPassword`. `now` = giây Unix.
pub fn export_backup(
    store: &Store,
    password: Option<&str>,
    now: u64,
) -> Result<(Vec<u8>, ExportSummary), BackupError> {
    let mut summary = ExportSummary::default();
    let mut entries = data_entries(store, &mut summary)?;
    for (sha, id) in attachment_contents(store)? {
        let (_, data) = store.attachment_data(&id)?;
        entries.push(Entry {
            path: format!("{ATTACHMENT_DIR}{sha}"),
            data,
        });
        summary.files += 1;
    }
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
    check_info(&tsubak::inspect(bytes)?)
}

/// [`inspect_backup`] trên tệp (chỉ đọc phần đầu, không nạp cả tệp).
pub fn inspect_backup_file(path: &std::path::Path) -> Result<BackupInfo, BackupError> {
    check_info(&tsubak::inspect_file(path)?)
}

fn check_info(info: &tsubak::Info) -> Result<BackupInfo, BackupError> {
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
const UPGRADABLE_SCHEMAS: [u32; 4] = [4, 5, 6, 7];

/// Trường văn bản thêm ở lược đồ v5 (`0005_giao_viec.sql`): bản sao lưu v4 không có, khôi phục điền rỗng.
const V5_DOCUMENT_FIELDS: [&str; 4] = ["leader", "co_departments", "expected_output", "remark"];

fn check_schema(backup: u32) -> Result<(), BackupError> {
    let local = local_schema();
    if backup == local || (UPGRADABLE_SCHEMAS.contains(&backup) && local == 8) {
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
    /// Nội dung tệp đính kèm đã nhận.
    pub files_stored: usize,
    /// Mục nội dung bị bỏ qua (không khớp bản ghi sống, sai loại, vượt trần).
    pub files_skipped: usize,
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
    parse_entries(
        backup.manifest.schema_version,
        backup
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.data.as_slice())),
    )
}

/// Kiểm + đọc bản ghi từ các mục của bản sao lưu (bỏ qua mục `dinh-kem/` - nội dung tệp đi riêng).
fn parse_entries<'a>(
    schema: u32,
    entries: impl Iterator<Item = (&'a str, &'a [u8])>,
) -> Result<ParsedBackup, BackupError> {
    check_schema(schema)?;
    let mut changes = Vec::new();
    let mut audit = None;
    let mut seen = BTreeSet::new();
    for (path, data) in entries {
        if path == AUDIT_PATH {
            audit = Some(
                serde_json::from_slice::<Vec<AuditEntry>>(data)
                    .map_err(|_| BackupError::Format("nhật ký thao tác"))?,
            );
            continue;
        }
        if schema >= ATTACHMENT_SCHEMA && is_content_path(path) {
            continue;
        }
        let entity = Entity::ALL
            .into_iter()
            .find(|e| entity_path(*e) == path)
            .filter(|e| schema >= ATTACHMENT_SCHEMA || *e != Entity::Attachment)
            .ok_or(BackupError::Format("tệp lạ"))?;
        seen.insert(entity.table());
        let rows: Vec<Change> = serde_json::from_slice(data).map_err(|_| BackupError::Format("bản ghi"))?;
        if rows.iter().any(|c| c.entity != entity) {
            return Err(BackupError::Format("bản ghi sai bảng"));
        }
        changes.extend(rows);
    }
    // Bản sao lưu do app tạo luôn có đủ mọi bảng của lược đồ nó + nhật ký: thiếu ⇒ không phải bản của app này (hoặc bị cắt).
    let expected = Entity::ALL.len() - usize::from(schema < ATTACHMENT_SCHEMA);
    if seen.len() != expected {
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

/// Mục nội dung tệp hợp lệ: `dinh-kem/<sha256 hex thường>`.
fn content_sha(path: &str) -> Option<&str> {
    path.strip_prefix(ATTACHMENT_DIR).filter(|h| {
        h.len() == 64
            && h.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}

fn is_content_path(path: &str) -> bool {
    path.starts_with(ATTACHMENT_DIR)
}

/// Nhận một nội dung tệp từ bản sao lưu: tên mục phải là SHA-256 của nội dung (thư viện đã kiểm SHA-256 theo bản kê),
/// rồi qua `Store::receive_attachment_content`. Từ chối/không khớp ⇒ đếm vào `files_skipped`, không lỗi.
fn receive_content(
    store: &mut Store,
    path: &str,
    sha256: &str,
    data: &[u8],
    report: &mut RestoreReport,
) -> Result<(), BackupError> {
    if content_sha(path) != Some(sha256) {
        report.files_skipped += 1;
        return Ok(());
    }
    match store.receive_attachment_content(data) {
        Ok(Received::Stored) => report.files_stored += 1,
        Ok(Received::AlreadyHad) => {}
        Ok(Received::Unknown) | Err(tmylink_core::Error::Attachment(_)) => report.files_skipped += 1,
        Err(e) => return Err(e.into()),
    }
    Ok(())
}

/// Khôi phục `.tsubak` vào kho: [`parse_backup`] rồi `Store::restore` trong MỘT giao dịch (lỗi ⇒ kho không đổi).
pub fn restore_backup(
    store: &mut Store,
    bytes: &[u8],
    password: Option<&str>,
) -> Result<RestoreReport, BackupError> {
    let backup = tsubak::import(bytes, APP_ID, password)?;
    let schema = backup.manifest.schema_version;
    let parsed = parse_entries(
        schema,
        backup
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.data.as_slice())),
    )?;
    let mut report = apply_parsed(store, &parsed)?;
    if schema >= ATTACHMENT_SCHEMA {
        let shas: std::collections::BTreeMap<&str, &str> = backup
            .manifest
            .entries
            .iter()
            .map(|e| (e.path.as_str(), e.sha256.as_str()))
            .collect();
        for e in backup.entries.iter().filter(|e| is_content_path(&e.path)) {
            let sha = shas.get(e.path.as_str()).copied().unwrap_or_default();
            receive_content(store, &e.path, sha, &e.data, &mut report)?;
        }
    }
    Ok(report)
}

fn apply_parsed(store: &mut Store, parsed: &ParsedBackup) -> Result<RestoreReport, BackupError> {
    let (r, audit_added) = store.restore(&parsed.changes, &parsed.audit)?;
    Ok(RestoreReport {
        applied: r.applied,
        skipped: r.skipped,
        audit_added,
        ..RestoreReport::default()
    })
}

/// Ghi `.tsubak` ra tệp `out` theo luồng (ADR-0021 mục 2.3): bản ghi trong bộ nhớ (nhỏ), nội dung tệp đính kèm đọc từ kho
/// từng tệp một (tối đa [`MAX_FILE_BYTES`]), không có bản rõ trên đĩa; lỗi/huỷ ⇒ không để lại tệp dở.
pub fn export_backup_file(
    store: &Store,
    out: &std::path::Path,
    password: Option<&str>,
    now: u64,
    ctl: &mut Control<'_>,
) -> Result<ExportSummary, BackupError> {
    let mut summary = ExportSummary::default();
    let rows: Vec<(String, tsubak::Source)> = data_entries(store, &mut summary)?
        .into_iter()
        .map(|e| (e.path, tsubak::Source::Bytes(e.data)))
        .collect();
    let files: Vec<(String, StoreInput<'_>)> = attachment_contents(store)?
        .into_iter()
        .map(|(sha, id)| (format!("{ATTACHMENT_DIR}{sha}"), StoreInput { store, id }))
        .collect();
    summary.files = files.len();
    let mut sources: Vec<(String, &dyn Input)> =
        rows.iter().map(|(p, s)| (p.clone(), s as &dyn Input)).collect();
    sources.extend(files.iter().map(|(p, i)| (p.clone(), i as &dyn Input)));
    tsubak::write_file_from(out, APP_ID, local_schema(), &sources, password, now, ctl)?;
    Ok(summary)
}

/// Nguồn nội dung một tệp đính kèm: đọc lại từ kho mỗi lượt (thư viện ghi hai lượt), đã kiểm SHA-256.
struct StoreInput<'s> {
    store: &'s Store,
    id: String,
}

impl Input for StoreInput<'_> {
    fn open(&self) -> std::io::Result<Box<dyn std::io::Read + '_>> {
        let (_, d) = self
            .store
            .attachment_data(&self.id)
            .map_err(|e| std::io::Error::other(e.to_string()))?;
        Ok(Box::new(std::io::Cursor::new(d)))
    }
}

/// Lượt 1: chỉ giữ mục bản ghi (nhỏ); nội dung tệp đi qua (thư viện vẫn kiểm SHA-256 từng mục).
#[derive(Default)]
struct RowSink {
    entries: Vec<(String, Vec<u8>)>,
    keep: bool,
}

impl Sink for RowSink {
    fn begin(&mut self, entry: &EntryInfo) -> std::io::Result<()> {
        self.keep = !is_content_path(&entry.path);
        if self.keep {
            self.entries.push((entry.path.clone(), Vec::new()));
        }
        Ok(())
    }
    fn data(&mut self, b: &[u8]) -> std::io::Result<()> {
        if self.keep
            && let Some(e) = self.entries.last_mut()
        {
            e.1.extend_from_slice(b);
        }
        Ok(())
    }
    fn end(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Lượt 2: nhận từng nội dung tệp (≤ [`MAX_FILE_BYTES`], lớn hơn ⇒ bỏ qua không giữ) vào kho.
struct ContentSink<'s> {
    store: &'s mut Store,
    report: RestoreReport,
    cur: Option<(String, String, Vec<u8>)>,
    failed: Option<BackupError>,
}

impl Sink for ContentSink<'_> {
    fn begin(&mut self, entry: &EntryInfo) -> std::io::Result<()> {
        self.cur = None;
        if !is_content_path(&entry.path) {
            return Ok(());
        }
        if entry.size > MAX_FILE_BYTES as u64 {
            self.report.files_skipped += 1;
            return Ok(());
        }
        self.cur = Some((
            entry.path.clone(),
            entry.sha256.clone(),
            Vec::with_capacity(usize::try_from(entry.size).unwrap_or(0)),
        ));
        Ok(())
    }
    fn data(&mut self, b: &[u8]) -> std::io::Result<()> {
        if let Some(c) = self.cur.as_mut() {
            c.2.extend_from_slice(b);
        }
        Ok(())
    }
    fn end(&mut self) -> std::io::Result<()> {
        let Some((path, sha, data)) = self.cur.take() else {
            return Ok(());
        };
        receive_content(self.store, &path, &sha, &data, &mut self.report).map_err(|e| {
            self.failed = Some(e);
            std::io::Error::other("kho")
        })
    }
}

/// Khôi phục từ tệp `.tsubak` theo luồng (ADR-0021 mục 2.3), hai lượt đọc: lượt 1 kiểm TOÀN BỘ tệp (mã hoá xác thực +
/// SHA-256 từng mục) và chỉ giữ bản ghi; đạt mới gộp bản ghi (một giao dịch, như [`restore_backup`]). Lượt 2 nhận nội
/// dung tệp đính kèm, mỗi tệp một giao dịch - đứt giữa chừng thì khôi phục lại cùng tệp sẽ nhận tiếp (lặp lại vô hại).
pub fn restore_backup_file(
    store: &mut Store,
    path: &std::path::Path,
    password: Option<&str>,
    ctl: &mut Control<'_>,
) -> Result<RestoreReport, BackupError> {
    let mut rows = RowSink::default();
    let manifest = tsubak::read_file_into(path, APP_ID, password, &mut rows, ctl)?;
    let schema = manifest.schema_version;
    let parsed = parse_entries(
        schema,
        rows.entries.iter().map(|(p, d)| (p.as_str(), d.as_slice())),
    )?;
    let mut report = apply_parsed(store, &parsed)?;
    if schema >= ATTACHMENT_SCHEMA && manifest.entries.iter().any(|e| is_content_path(&e.path)) {
        let mut sink = ContentSink {
            store,
            report,
            cur: None,
            failed: None,
        };
        let res = tsubak::read_file_into(path, APP_ID, password, &mut sink, &mut Control::default());
        if let Some(e) = sink.failed.take() {
            return Err(e);
        }
        res?;
        report = sink.report;
    }
    Ok(report)
}
