//! Nguyên liệu đồng bộ (ADR-0004 mục 4): xuất thay đổi kể từ một HLC và áp thay đổi nhận được theo LWW.
//! Giao thức truyền (TsuLink, mTLS) thuộc P7; ở đây chỉ có phần dữ liệu, lặp lại không tạo bản sao (idempotent).

use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{Error, Result};
use crate::hlc::{MAX_DRIFT_MS, Timestamp};
use crate::model::{Content, Document, Entity, Group, Note, Reminder, System, Unit};
use crate::store::{Store, check_setting_key, read_fields, to_values, upsert};

/// Một thay đổi của một bản ghi (trạng thái mới nhất, không phải hiệu).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Change {
    /// Loại bản ghi.
    pub entity: Entity,
    /// Mã bản ghi.
    pub id: String,
    /// HLC của lần ghi.
    pub hlc: String,
    /// Bia mộ.
    pub deleted: bool,
    /// Lúc tạo.
    pub created_ms: i64,
    /// Lúc sửa.
    pub updated_ms: i64,
    /// Cột nội dung (rỗng nếu bia mộ).
    pub fields: Map<String, Value>,
}

/// Một dòng nhật ký thao tác (không nội dung).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEntry {
    /// HLC (cũng là khoá).
    pub hlc: String,
    /// Mã nút thiết bị.
    pub device: String,
    /// Tên bảng.
    pub entity: String,
    /// Mã bản ghi.
    pub row_id: String,
    /// create / update / delete.
    pub action: String,
    /// Mili giây Unix.
    pub at_ms: i64,
}

/// Kết quả áp thay đổi.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ApplyReport {
    /// Số thay đổi đã ghi (mới hơn bản cục bộ).
    pub applied: usize,
    /// Số thay đổi bỏ qua (cũ hơn hoặc trùng).
    pub skipped: usize,
}

/// Số thay đổi tối đa một lần xuất/áp.
pub const MAX_BATCH: usize = 5000;

impl Store {
    /// Thay đổi có HLC > `since` (mọi bảng, kể cả bia mộ), tăng dần theo HLC, tối đa `limit`.
    pub fn changes_since(&self, since: Option<&str>, limit: usize) -> Result<Vec<Change>> {
        if let Some(s) = since {
            s.parse::<Timestamp>()?;
        }
        let since = since.unwrap_or("");
        let limit = limit.clamp(1, MAX_BATCH);
        let mut all = Vec::new();
        for e in Entity::ALL {
            let cols = change_columns(e);
            let sql = format!(
                "SELECT {cols} FROM {} WHERE hlc > ?1 ORDER BY hlc LIMIT ?2",
                e.table()
            );
            let mut stmt = self.conn.prepare_cached(&sql)?;
            let mut rows = stmt.query(params![since, i64::try_from(limit).unwrap_or(i64::MAX)])?;
            while let Some(r) = rows.next()? {
                all.push(read_change(r, e)?);
            }
        }
        all.sort_by(|a, b| a.hlc.cmp(&b.hlc));
        all.truncate(limit);
        Ok(all)
    }

    /// Áp các thay đổi nhận được trong MỘT giao dịch: bản mới hơn (HLC lớn hơn) thắng, bia mộ thắng nếu mới hơn.
    /// Một thay đổi không hợp lệ ⇒ huỷ cả lô, không ghi gì.
    pub fn apply_changes(&mut self, changes: &[Change]) -> Result<ApplyReport> {
        if changes.len() > MAX_BATCH {
            return Err(Error::InvalidChange("batch too large"));
        }
        let prepared = self.prepare_changes(changes)?;
        let tx = self.conn.transaction()?;
        let report = write_changes(&tx, &prepared)?;
        crate::store::meta_set(&tx, "hlc", &self.hlc.last().to_string())?;
        tx.commit()?;
        Ok(report)
    }

    /// Kiểm toàn bộ lô (HLC, mã, nội dung, lệch đồng hồ) rồi cho đồng hồ lõi ghi nhận các mốc - chưa ghi gì vào CSDL.
    fn prepare_changes<'c>(
        &mut self,
        changes: impl IntoIterator<Item = &'c Change>,
    ) -> Result<Vec<Prepared<'c>>> {
        let mut prepared = Vec::new();
        for c in changes {
            let ts: Timestamp = c.hlc.parse().map_err(|_| Error::InvalidChange("hlc"))?;
            check_id(c.entity, &c.id)?;
            let values = if c.deleted {
                if !c.fields.is_empty() {
                    return Err(Error::InvalidChange("tombstone fields"));
                }
                None
            } else {
                check_content(c.entity, &c.fields)?;
                Some(to_values(c.entity, &c.fields)?)
            };
            prepared.push(Prepared {
                change: c,
                ts,
                values,
            });
        }
        // Đồng hồ: lệch quá ngưỡng ở bất kỳ thay đổi nào ⇒ từ chối cả lô trước khi đổi trạng thái HLC.
        let pt = self.hlc.wall_ms();
        if let Some(ts) = prepared
            .iter()
            .map(|x| x.ts)
            .find(|ts| ts.wall_ms > pt.saturating_add(MAX_DRIFT_MS))
        {
            return Err(Error::ClockDrift {
                drift_ms: ts.wall_ms - pt,
            });
        }
        for p in &prepared {
            self.hlc.observe(p.ts)?;
        }
        Ok(prepared)
    }

    /// Mọi bản ghi (kể cả bia mộ) của một loại, tăng dần theo HLC - dùng cho sao lưu `.tsubak`.
    pub fn all_changes(&self, entity: Entity) -> Result<Vec<Change>> {
        let sql = format!(
            "SELECT {} FROM {} ORDER BY hlc",
            change_columns(entity),
            entity.table()
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let mut rows = stmt.query([])?;
        let mut out = Vec::new();
        while let Some(r) = rows.next()? {
            out.push(read_change(r, entity)?);
        }
        Ok(out)
    }

    /// Toàn bộ nhật ký thao tác, tăng dần theo HLC - dùng cho sao lưu `.tsubak`.
    pub fn all_audit(&self) -> Result<Vec<AuditEntry>> {
        let mut stmt = self
            .conn
            .prepare("SELECT hlc, device, entity, row_id, action, at_ms FROM audit_log ORDER BY hlc")?;
        let rows = stmt.query_map([], read_audit)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Khôi phục từ bản sao lưu: hợp `changes` theo đúng luật LWW của đồng bộ (bản cục bộ mới hơn được giữ, bia mộ
    /// không bị làm sống lại) và hợp `audit` (chỉ thêm) trong MỘT giao dịch, không giới hạn [`MAX_BATCH`]. Kiểm toàn
    /// bộ trước khi ghi: một mục hỏng ⇒ không ghi gì. Mã nút của kho này giữ nguyên (ADR-0004 mục 4.7) nên các ghi sau
    /// khôi phục không trùng HLC với thiết bị đã tạo bản sao lưu. Bản ghi được ghi lại đi vào nhật ký đồng bộ như mọi
    /// lần ghi khác (thiết bị đã ghép đôi nhận ở lần đồng bộ kế). Trả (kết quả hợp bản ghi, số dòng nhật ký mới).
    pub fn restore(&mut self, changes: &[Change], audit: &[AuditEntry]) -> Result<(ApplyReport, usize)> {
        check_audit(audit)?;
        let prepared = self.prepare_changes(changes)?;
        let tx = self.conn.transaction()?;
        let report = write_changes(&tx, &prepared)?;
        let added = write_audit(&tx, audit)?;
        crate::store::meta_set(&tx, "hlc", &self.hlc.last().to_string())?;
        tx.commit()?;
        Ok((report, added))
    }

    /// Nhật ký thao tác có HLC > `since`, tăng dần.
    pub fn audit_since(&self, since: Option<&str>, limit: usize) -> Result<Vec<AuditEntry>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT hlc, device, entity, row_id, action, at_ms FROM audit_log WHERE hlc > ?1 ORDER BY hlc LIMIT ?2",
        )?;
        let limit = i64::try_from(limit.clamp(1, MAX_BATCH)).unwrap_or(i64::MAX);
        let rows = stmt.query_map(params![since.unwrap_or(""), limit], |r| {
            Ok(AuditEntry {
                hlc: r.get(0)?,
                device: r.get(1)?,
                entity: r.get(2)?,
                row_id: r.get(3)?,
                action: r.get(4)?,
                at_ms: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Nhật ký của một bản ghi (mới nhất trước).
    pub fn audit_for(&self, entity: Entity, id: &str) -> Result<Vec<AuditEntry>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT hlc, device, entity, row_id, action, at_ms FROM audit_log
             WHERE entity = ?1 AND row_id = ?2 ORDER BY hlc DESC",
        )?;
        let rows = stmt.query_map(params![entity.table(), id], |r| {
            Ok(AuditEntry {
                hlc: r.get(0)?,
                device: r.get(1)?,
                entity: r.get(2)?,
                row_id: r.get(3)?,
                action: r.get(4)?,
                at_ms: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Ghi một lô phiên bản nhận về (bản ghi nội dung và dòng nhật ký xen nhau) trong MỘT giao dịch, đúng thứ tự lô -
    /// kết quả như áp lần lượt từng mục (phiếu HD-0038, `RowStore::put_many` của tsulink). Trả `seq` trong `sync_log` của
    /// từng mục ngay sau khi áp mục đó: mục bị bỏ qua (bản cục bộ mới hơn, nhật ký trùng HLC) mang `seq` hiện có; khoá lặp
    /// lại trong lô thì mục sau đè mục trước và nhận `seq` mới hơn. Vì vậy `seq` trả về chỉ tăng nghiêm ngặt khi không mục nào
    /// bị bỏ qua. Một mục không hợp lệ ⇒ huỷ cả lô, không ghi gì (mọi kiểm tra chạy trước khi mở giao dịch).
    pub fn apply_log_batch(&mut self, items: &[LogRow]) -> Result<Vec<u64>> {
        if items.len() > MAX_BATCH {
            return Err(Error::InvalidChange("batch too large"));
        }
        for it in items {
            if let LogRow::Audit(a) = it {
                check_audit(std::slice::from_ref(a))?;
            }
        }
        let prepared = self.prepare_changes(items.iter().filter_map(|it| match it {
            LogRow::Record(c) => Some(c),
            LogRow::Audit(_) => None,
        }))?;
        let mut prepared = prepared.into_iter();
        let tx = self.conn.transaction()?;
        let mut seqs = Vec::with_capacity(items.len());
        for it in items {
            let (table, key) = match it {
                LogRow::Record(c) => {
                    let p = prepared.next().ok_or(Error::InvalidChange("batch"))?;
                    write_changes(&tx, std::slice::from_ref(&p))?;
                    (c.entity.table(), c.id.as_str())
                }
                LogRow::Audit(a) => {
                    write_audit(&tx, std::slice::from_ref(a))?;
                    (AUDIT_TABLE, a.hlc.as_str())
                }
            };
            seqs.push(seq_of(&tx, table, key)?.ok_or(Error::InvalidChange("sync_log"))?);
        }
        crate::store::meta_set(&tx, "hlc", &self.hlc.last().to_string())?;
        tx.commit()?;
        Ok(seqs)
    }

    /// Hợp nhật ký nhận được (chỉ thêm, trùng HLC bỏ qua).
    pub fn apply_audit(&mut self, entries: &[AuditEntry]) -> Result<usize> {
        if entries.len() > MAX_BATCH {
            return Err(Error::InvalidChange("batch too large"));
        }
        check_audit(entries)?;
        let tx = self.conn.transaction()?;
        let n = write_audit(&tx, entries)?;
        tx.commit()?;
        Ok(n)
    }
}

/// Một thay đổi đã kiểm, chờ ghi.
struct Prepared<'c> {
    change: &'c Change,
    ts: Timestamp,
    values: Option<Vec<rusqlite::types::Value>>,
}

/// Ghi các thay đổi đã kiểm theo LWW trong giao dịch `tx`.
fn write_changes(tx: &rusqlite::Transaction<'_>, prepared: &[Prepared<'_>]) -> Result<ApplyReport> {
    let mut report = ApplyReport::default();
    for p in prepared {
        let c = p.change;
        let local: Option<String> = tx
            .query_row(
                &format!("SELECT hlc FROM {} WHERE id = ?1", c.entity.table()),
                [&c.id],
                |r| r.get(0),
            )
            .optional()?;
        if local.as_deref().is_some_and(|l| l >= c.hlc.as_str()) {
            report.skipped += 1;
            continue;
        }
        if c.entity == Entity::Attachment && !attachment_applicable(tx, c, local.is_some())? {
            report.skipped += 1;
            continue;
        }
        upsert(
            tx,
            c.entity,
            &c.id,
            &c.hlc,
            p.values.as_deref(),
            c.created_ms,
            c.updated_ms,
        )?;
        report.applied += 1;
    }
    Ok(report)
}

/// Bản ghi tệp đính kèm nhận về (ADR-0021 mục 2.1): văn bản chứa nó đã là bia mộ trên máy này ⇒ bỏ (trigger đã xoá hẳn tệp
/// của văn bản đó; nhận lại sẽ hồi sinh tệp mồ côi). Văn bản chưa tới thì vẫn nhận (lô có thể tới trước văn bản). Bản ghi
/// đang có mà đổi mã băm ⇒ nội dung cũ không còn đúng, xoá để xin lại.
fn attachment_applicable(tx: &rusqlite::Transaction<'_>, c: &Change, had: bool) -> Result<bool> {
    if c.deleted {
        return Ok(true);
    }
    let doc = c
        .fields
        .get("document_id")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let dead: Option<i64> = tx
        .query_row("SELECT deleted FROM documents WHERE id = ?1", [doc], |r| r.get(0))
        .optional()?;
    if dead == Some(1) {
        return Ok(false);
    }
    if had {
        let sha = c.fields.get("sha256").and_then(Value::as_str).unwrap_or_default();
        tx.execute(
            "DELETE FROM attachment_blobs WHERE id = ?1 AND (SELECT sha256 FROM attachments WHERE id = ?1) <> ?2",
            params![c.id, sha],
        )?;
    }
    Ok(true)
}

/// Kiểm dòng nhật ký: HLC, loại bản ghi, mã, thiết bị trùng nút trong HLC, hành động.
fn check_audit(entries: &[AuditEntry]) -> Result<()> {
    for e in entries {
        let ts: Timestamp = e.hlc.parse().map_err(|_| Error::InvalidChange("hlc"))?;
        let ent = Entity::from_name(&e.entity)?;
        check_id(ent, &e.row_id)?;
        if e.device != ts.node.to_string() || !matches!(e.action.as_str(), "create" | "update" | "delete") {
            return Err(Error::InvalidChange("audit"));
        }
    }
    Ok(())
}

/// Thêm dòng nhật ký (trùng HLC bỏ qua); trả số dòng mới.
fn write_audit(tx: &rusqlite::Transaction<'_>, entries: &[AuditEntry]) -> Result<usize> {
    let mut n = 0;
    for e in entries {
        n += tx.execute(
            "INSERT OR IGNORE INTO audit_log (hlc, device, entity, row_id, action, at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![e.hlc, e.device, e.entity, e.row_id, e.action, e.at_ms],
        )?;
    }
    Ok(n)
}

fn read_audit(r: &Row<'_>) -> rusqlite::Result<AuditEntry> {
    Ok(AuditEntry {
        hlc: r.get(0)?,
        device: r.get(1)?,
        entity: r.get(2)?,
        row_id: r.get(3)?,
        action: r.get(4)?,
        at_ms: r.get(5)?,
    })
}

fn check_id(entity: Entity, id: &str) -> Result<()> {
    if entity == Entity::Setting {
        return check_setting_key(id).map_err(|_| Error::InvalidChange("id"));
    }
    uuid::Uuid::try_parse(id)
        .map(|_| ())
        .map_err(|_| Error::InvalidChange("id"))
}

fn check_typed<T: Content>(fields: &Map<String, Value>) -> Result<()> {
    serde_json::from_value::<T>(Value::Object(fields.clone()))
        .map_err(|_| Error::InvalidChange("fields"))?
        .check()
}

/// Kiểm nội dung theo kiểu thật của loại bản ghi (enum, ngày, URL https...).
fn check_content(entity: Entity, fields: &Map<String, Value>) -> Result<()> {
    match entity {
        Entity::Unit => check_typed::<Unit>(fields),
        Entity::Group => check_typed::<Group>(fields),
        Entity::System => check_typed::<System>(fields),
        Entity::Document => check_typed::<Document>(fields),
        Entity::Reminder => check_typed::<Reminder>(fields),
        Entity::Note => check_typed::<Note>(fields),
        Entity::Attachment => check_typed::<crate::attachment::AttachmentRecord>(fields),
        Entity::Setting => match fields.get("value") {
            Some(Value::String(_)) => Ok(()),
            _ => Err(Error::InvalidChange("fields")),
        },
    }
}

/// Cột đọc một [`Change`]: id, hlc, deleted, created_ms, updated_ms, rồi cột nội dung.
fn change_columns(e: Entity) -> String {
    let mut cols = String::from("id, hlc, deleted, created_ms, updated_ms");
    for c in e.columns() {
        cols.push_str(", ");
        cols.push_str(c.name);
    }
    cols
}

fn read_change(r: &Row<'_>, e: Entity) -> Result<Change> {
    let deleted: i64 = r.get(2)?;
    Ok(Change {
        entity: e,
        id: r.get(0)?,
        hlc: r.get(1)?,
        deleted: deleted != 0,
        created_ms: r.get(3)?,
        updated_ms: r.get(4)?,
        fields: if deleted == 0 {
            read_fields(r, e, 5)?
        } else {
            Map::new()
        },
    })
}

// ---- Nhật ký số thứ tự cho TsuLink (lược đồ v4, ADR-0008 mục 2.3) ----

/// Tên bảng nhật ký thao tác khi đi qua đồng bộ (khoá = HLC, bất biến).
pub const AUDIT_TABLE: &str = "audit_log";

/// Một phiên bản trong nhật ký đồng bộ: bản ghi nội dung (kể cả bia mộ) hoặc dòng nhật ký thao tác.
#[derive(Debug, Clone, PartialEq)]
pub enum LogRow {
    /// Bản ghi của một trong 7 bảng nội dung.
    Record(Change),
    /// Dòng nhật ký thao tác.
    Audit(AuditEntry),
}

impl LogRow {
    /// HLC của phiên bản.
    #[must_use]
    pub fn hlc(&self) -> &str {
        match self {
            Self::Record(c) => &c.hlc,
            Self::Audit(a) => &a.hlc,
        }
    }
}

/// Vị trí đã đọc trong nhật ký của một thiết bị khác.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncCursor {
    /// Mã nhật ký của thiết bị kia.
    pub log: String,
    /// `seq` lớn nhất đã nhận.
    pub seq: u64,
}

fn seq_of(conn: &rusqlite::Connection, table: &str, key: &str) -> Result<Option<u64>> {
    let n: Option<i64> = conn
        .prepare_cached("SELECT seq FROM sync_log WHERE tbl = ?1 AND key = ?2")?
        .query_row(params![table, key], |r| r.get(0))
        .optional()?;
    n.map(to_u64).transpose()
}

fn to_u64(n: i64) -> Result<u64> {
    u64::try_from(n).map_err(|_| Error::InvalidChange("seq"))
}

fn to_i64(n: u64) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

impl Store {
    /// Mã nhật ký của kho (32 hex ngẫu nhiên, tạo lần đầu gọi, cố định suốt đời kho).
    pub fn log_id(&self) -> Result<String> {
        if let Some(id) = crate::store::meta_get(&self.conn, "sync.log_id")? {
            return Ok(id);
        }
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|_| Error::KeyUnavailable)?;
        let id = format!("{:032x}", u128::from_be_bytes(b));
        crate::store::meta_set(&self.conn, "sync.log_id", &id)?;
        Ok(id)
    }

    /// `seq` hiện tại của `(table, key)` trong nhật ký đồng bộ.
    pub fn row_seq(&self, table: &str, key: &str) -> Result<Option<u64>> {
        seq_of(&self.conn, table, key)
    }

    /// Phiên bản hiện tại của `(table, key)` (bảng nội dung hoặc [`AUDIT_TABLE`]); bảng lạ ⇒ lỗi.
    pub fn log_get(&self, table: &str, key: &str) -> Result<Option<LogRow>> {
        if table == AUDIT_TABLE {
            let mut stmt = self.conn.prepare_cached(
                "SELECT hlc, device, entity, row_id, action, at_ms FROM audit_log WHERE hlc = ?1",
            )?;
            return Ok(stmt
                .query_row([key], |r| {
                    Ok(AuditEntry {
                        hlc: r.get(0)?,
                        device: r.get(1)?,
                        entity: r.get(2)?,
                        row_id: r.get(3)?,
                        action: r.get(4)?,
                        at_ms: r.get(5)?,
                    })
                })
                .optional()?
                .map(LogRow::Audit));
        }
        let e = Entity::from_name(table)?;
        let sql = format!("SELECT {} FROM {} WHERE id = ?1", change_columns(e), e.table());
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let mut rows = stmt.query([key])?;
        match rows.next()? {
            Some(r) => Ok(Some(LogRow::Record(read_change(r, e)?))),
            None => Ok(None),
        }
    }

    /// Tối đa `limit` phiên bản có `seq > after`, tăng dần theo `seq`.
    pub fn log_after(&self, after: u64, limit: usize) -> Result<Vec<(u64, LogRow)>> {
        let limit = i64::try_from(limit.clamp(1, MAX_BATCH)).unwrap_or(i64::MAX);
        let keys: Vec<(i64, String, String)> = self
            .conn
            .prepare_cached("SELECT seq, tbl, key FROM sync_log WHERE seq > ?1 ORDER BY seq LIMIT ?2")?
            .query_map(params![to_i64(after), limit], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut out = Vec::with_capacity(keys.len());
        for (seq, tbl, key) in keys {
            // Dòng nhật ký luôn đi cùng bản ghi trong cùng giao dịch; thiếu bản ghi = kho hỏng.
            let row = self
                .log_get(&tbl, &key)?
                .ok_or(Error::InvalidChange("sync_log"))?;
            out.push((to_u64(seq)?, row));
        }
        Ok(out)
    }

    /// HLC lớn nhất trong các bảng đồng bộ (gồm bia mộ và nhật ký thao tác).
    pub fn max_hlc(&self) -> Result<Option<Timestamp>> {
        let mut parts: Vec<String> = Entity::ALL
            .iter()
            .map(|e| format!("SELECT max(hlc) AS m FROM {}", e.table()))
            .collect();
        parts.push(format!("SELECT max(hlc) AS m FROM {AUDIT_TABLE}"));
        let sql = format!("SELECT max(m) FROM ({})", parts.join(" UNION ALL "));
        let m: Option<String> = self.conn.query_row(&sql, [], |r| r.get(0))?;
        m.map(|s| s.parse()).transpose()
    }

    /// Vị trí đã đọc trong nhật ký của thiết bị `peer`.
    pub fn sync_cursor(&self, peer: &str) -> Result<Option<SyncCursor>> {
        let c: Option<(String, i64)> = self
            .conn
            .prepare_cached("SELECT log, seq FROM sync_cursors WHERE peer = ?1")?
            .query_row([peer], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        c.map(|(log, seq)| {
            Ok(SyncCursor {
                log,
                seq: to_u64(seq)?,
            })
        })
        .transpose()
    }

    /// Lưu vị trí đọc của thiết bị `peer`.
    pub fn set_sync_cursor(&self, peer: &str, cursor: &SyncCursor) -> Result<()> {
        self.conn
            .prepare_cached(
                "INSERT INTO sync_cursors (peer, log, seq) VALUES (?1, ?2, ?3)
                 ON CONFLICT(peer) DO UPDATE SET log = excluded.log, seq = excluded.seq",
            )?
            .execute(params![peer, cursor.log, to_i64(cursor.seq)])?;
        Ok(())
    }

    /// Xoá hẳn bia mộ có mốc (phần mili giây của HLC) nhỏ hơn `before_ms`, kèm dòng nhật ký đồng bộ của chúng.
    pub fn purge_tombstones(&mut self, before_ms: u64) -> Result<usize> {
        let bound = format!("{:012x}", before_ms.min(0xffff_ffff_ffff));
        let tx = self.conn.transaction()?;
        let mut n = 0;
        for e in Entity::ALL {
            tx.execute(
                &format!(
                    "DELETE FROM sync_log WHERE tbl = ?1 AND key IN
                       (SELECT id FROM {t} WHERE deleted = 1 AND hlc < ?2)",
                    t = e.table()
                ),
                params![e.table(), bound],
            )?;
            n += tx.execute(
                &format!("DELETE FROM {} WHERE deleted = 1 AND hlc < ?1", e.table()),
                [&bound],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }
}
