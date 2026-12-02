//! Nguyên liệu đồng bộ (ADR-0004 mục 4): xuất thay đổi kể từ một HLC và áp thay đổi nhận được theo LWW.
//! Giao thức truyền (TsuLink, mTLS) thuộc P7; ở đây chỉ có phần dữ liệu, lặp lại không tạo bản sao (idempotent).

use rusqlite::{OptionalExtension, params};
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
            let mut cols = String::from("id, hlc, deleted, created_ms, updated_ms");
            for c in e.columns() {
                cols.push_str(", ");
                cols.push_str(c.name);
            }
            let sql = format!(
                "SELECT {cols} FROM {} WHERE hlc > ?1 ORDER BY hlc LIMIT ?2",
                e.table()
            );
            let mut stmt = self.conn.prepare_cached(&sql)?;
            let mut rows = stmt.query(params![since, i64::try_from(limit).unwrap_or(i64::MAX)])?;
            while let Some(r) = rows.next()? {
                let deleted: i64 = r.get(2)?;
                all.push(Change {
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
                });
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
        // Kiểm toàn bộ trước khi ghi.
        let mut prepared = Vec::with_capacity(changes.len());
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
            prepared.push((c, ts, values));
        }
        let mut report = ApplyReport::default();
        // Đồng hồ: lệch quá ngưỡng ở bất kỳ thay đổi nào ⇒ từ chối cả lô trước khi đổi trạng thái HLC.
        let pt = self.hlc.wall_ms();
        if let Some(ts) = prepared
            .iter()
            .map(|x| x.1)
            .find(|ts| ts.wall_ms > pt.saturating_add(MAX_DRIFT_MS))
        {
            return Err(Error::ClockDrift {
                drift_ms: ts.wall_ms - pt,
            });
        }
        for (_, ts, _) in &prepared {
            self.hlc.observe(*ts)?;
        }
        let tx = self.conn.transaction()?;
        for (c, _, values) in &prepared {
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
            upsert(
                &tx,
                c.entity,
                &c.id,
                &c.hlc,
                values.as_deref(),
                c.created_ms,
                c.updated_ms,
            )?;
            report.applied += 1;
        }
        crate::store::meta_set(&tx, "hlc", &self.hlc.last().to_string())?;
        tx.commit()?;
        Ok(report)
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

    /// Hợp nhật ký nhận được (chỉ thêm, trùng HLC bỏ qua).
    pub fn apply_audit(&mut self, entries: &[AuditEntry]) -> Result<usize> {
        if entries.len() > MAX_BATCH {
            return Err(Error::InvalidChange("batch too large"));
        }
        for e in entries {
            let ts: Timestamp = e.hlc.parse().map_err(|_| Error::InvalidChange("hlc"))?;
            let ent = Entity::from_name(&e.entity)?;
            check_id(ent, &e.row_id)?;
            if e.device != ts.node.to_string() || !matches!(e.action.as_str(), "create" | "update" | "delete")
            {
                return Err(Error::InvalidChange("audit"));
            }
        }
        let tx = self.conn.transaction()?;
        let mut n = 0;
        for e in entries {
            n += tx.execute(
                "INSERT OR IGNORE INTO audit_log (hlc, device, entity, row_id, action, at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![e.hlc, e.device, e.entity, e.row_id, e.action, e.at_ms],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }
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
        Entity::Setting => match fields.get("value") {
            Some(Value::String(_)) => Ok(()),
            _ => Err(Error::InvalidChange("fields")),
        },
    }
}
