//! Đồng bộ thiết bị qua TsuLink (ADR-0008): [`CoreRowStore`] là `RowStore` của tsulink đặt thẳng lên các bảng đồng bộ
//! của kho lõi (SQLCipher) - không có bản sao rõ `rows.jsonl`, chỉ MỘT thứ tự LWW (HLC lõi ↔ [`Hlc`] 1-1).
//!
//! - Bảng đi qua đồng bộ: 7 bảng nội dung của lõi + [`AUDIT_TABLE`] (khoá = HLC, bất biến). Bảng riêng thiết bị
//!   (`packs`, `monitor_checks`, `danhba_*`, `meta`, `sync_*`) không bao giờ lộ ra.
//! - Giá trị JSON có phiên bản [`VALUE_VERSION`]: bản ghi `{"v":1,"created_ms","updated_ms","fields"}`, nhật ký thao tác
//!   `{"v":1,"device","entity","row_id","action","at_ms"}`; bia mộ = `None`.
//! - Ghi nhận về đi qua `Store::apply_changes` / `apply_audit` của lõi: cùng đường kiểm (kiểu, mã, nội dung, lệch đồng
//!   hồ) và đồng hồ lõi ghi nhận mốc nhận về.

pub mod backup;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use serde_json::{Map, Value, json};
use tmylink_core::hlc::{NodeId, Timestamp};
use tmylink_core::store::SCHEMA_VERSION;
use tmylink_core::{AUDIT_TABLE, AuditEntry, Change, Entity, LogRow, Store, SyncCursor};
pub use tsulink::Error;
use tsulink::node::{Node, NodeConfig};
use tsulink::sync::hlc::Hlc;
use tsulink::sync::table::{Cursor, Row, RowStore};
pub use tsulink::vault::StorageKey;

/// Mã sản phẩm trong QR và lời rao TsuLink.
pub const APP_ID: &str = "tmylink";

/// Phiên bản định dạng giá trị JSON đi qua đồng bộ.
pub const VALUE_VERSION: u64 = 1;

/// HLC lõi → HLC tsulink (nút giữ dạng 16 hex thường của lõi).
#[must_use]
pub fn to_link_hlc(ts: &Timestamp) -> Hlc {
    Hlc {
        ms: ts.wall_ms,
        c: ts.counter,
        node: ts.node.to_string(),
    }
}

/// HLC tsulink → HLC lõi. Nút không phải 16 hex thường (vd. vân tay do `Node::write` tạo) hoặc mốc vượt khuôn lõi
/// (48 bit ms, 24 bit đếm) ⇒ lỗi: thứ tự chuỗi của lõi chỉ trùng thứ tự `(ms, c, node)` trong khuôn đó.
pub fn from_link_hlc(h: &Hlc) -> Result<Timestamp, Error> {
    let bad = || Error::Corrupt("HLC không theo khuôn lõi");
    if h.ms > 0xffff_ffff_ffff || h.c > 0xff_ffff {
        return Err(bad());
    }
    let node: NodeId = h.node.parse().map_err(|_| bad())?;
    if node.to_string() != h.node {
        return Err(bad());
    }
    Ok(Timestamp {
        wall_ms: h.ms,
        counter: h.c,
        node,
    })
}

fn core_err(e: &tmylink_core::Error) -> Error {
    match e {
        tmylink_core::Error::Sqlite(_)
        | tmylink_core::Error::WrongKeyOrNotDatabase
        | tmylink_core::Error::DatabaseMissing
        | tmylink_core::Error::KeyUnavailable => Error::Io(std::io::ErrorKind::Other),
        tmylink_core::Error::ClockDrift { .. } => Error::Corrupt("lệch đồng hồ quá ngưỡng"),
        _ => Error::Corrupt("bản ghi đồng bộ không hợp lệ"),
    }
}

fn to_row(r: LogRow) -> Option<Row> {
    let (table, key, hlc, value) = match r {
        LogRow::Record(c) => {
            let value = (!c.deleted).then(|| {
                json!({
                    "v": VALUE_VERSION,
                    "created_ms": c.created_ms,
                    "updated_ms": c.updated_ms,
                    "fields": Value::Object(c.fields),
                })
            });
            (c.entity.table().to_owned(), c.id, c.hlc, value)
        }
        LogRow::Audit(a) => {
            let value = json!({
                "v": VALUE_VERSION,
                "device": a.device,
                "entity": a.entity,
                "row_id": a.row_id,
                "action": a.action,
                "at_ms": a.at_ms,
            });
            (AUDIT_TABLE.to_owned(), a.hlc.clone(), a.hlc, Some(value))
        }
    };
    let ts: Timestamp = hlc.parse().ok()?;
    Some(Row {
        table,
        key,
        hlc: to_link_hlc(&ts),
        value,
    })
}

fn obj(v: Option<Value>) -> Result<Map<String, Value>, Error> {
    let bad = Error::Corrupt("giá trị đồng bộ sai định dạng");
    let Some(Value::Object(m)) = v else {
        return Err(bad);
    };
    if m.get("v").and_then(Value::as_u64) != Some(VALUE_VERSION) {
        return Err(Error::Corrupt("phiên bản giá trị đồng bộ không hỗ trợ"));
    }
    Ok(m)
}

fn int(m: &Map<String, Value>, k: &str) -> Result<i64, Error> {
    m.get(k)
        .and_then(Value::as_i64)
        .ok_or(Error::Corrupt("giá trị đồng bộ sai định dạng"))
}

fn text(m: &mut Map<String, Value>, k: &str) -> Result<String, Error> {
    match m.remove(k) {
        Some(Value::String(s)) => Ok(s),
        _ => Err(Error::Corrupt("giá trị đồng bộ sai định dạng")),
    }
}

fn wall_ms_i64(ts: &Timestamp) -> i64 {
    i64::try_from(ts.wall_ms).unwrap_or(i64::MAX)
}

/// `RowStore` của tsulink trên kho lõi. App giữ cùng `Arc<Mutex<Store>>` để đọc/ghi sổ; mỗi kho chỉ một `Node`.
#[derive(Debug)]
pub struct CoreRowStore {
    store: Arc<Mutex<Store>>,
    log_id: String,
}

impl CoreRowStore {
    /// Bọc kho lõi (tạo mã nhật ký nếu chưa có).
    pub fn new(store: Arc<Mutex<Store>>) -> Result<Self, Error> {
        let log_id = {
            let s = store.lock().map_err(|_| Error::Corrupt("khoá kho bị đầu độc"))?;
            s.log_id().map_err(|e| core_err(&e))?
        };
        Ok(Self { store, log_id })
    }

    /// Kho lõi bên dưới.
    #[must_use]
    pub fn store(&self) -> &Arc<Mutex<Store>> {
        &self.store
    }

    fn lock(&self) -> Result<MutexGuard<'_, Store>, Error> {
        self.store
            .lock()
            .map_err(|_| Error::Corrupt("khoá kho bị đầu độc"))
    }

    /// Ghi một lô phiên bản nhận về trong MỘT giao dịch SQLCipher (phiếu HD-0038): đổi cả lô sang khuôn lõi trước khi
    /// khoá kho - một bản ghi sai ⇒ không ghi gì; lõi kiểm nội dung + lệch đồng hồ rồi mới ghi, lỗi ⇒ huỷ cả giao dịch.
    fn put_batch(&self, rows: Vec<Row>) -> Result<Vec<u64>, Error> {
        let items = rows.into_iter().map(to_log_row).collect::<Result<Vec<_>, _>>()?;
        // Lõi bỏ qua bản cũ hơn bản cục bộ (ghi xen giữa `get` và `put`): mục đó nhận `seq` hiện có, đã mới hơn.
        self.lock()?.apply_log_batch(&items).map_err(|e| core_err(&e))
    }
}

/// Bản ghi tsulink → phiên bản lõi (bản ghi nội dung hoặc dòng nhật ký thao tác), chưa ghi gì.
fn to_log_row(row: Row) -> Result<LogRow, Error> {
    let ts = from_link_hlc(&row.hlc)?;
    let hlc = ts.to_string();
    if row.table == AUDIT_TABLE {
        let mut m = obj(row.value)?;
        if row.key != hlc {
            return Err(Error::Corrupt("khoá nhật ký phải là HLC"));
        }
        return Ok(LogRow::Audit(AuditEntry {
            at_ms: int(&m, "at_ms")?,
            hlc,
            device: text(&mut m, "device")?,
            entity: text(&mut m, "entity")?,
            row_id: text(&mut m, "row_id")?,
            action: text(&mut m, "action")?,
        }));
    }
    let entity = Entity::from_name(&row.table).map_err(|_| Error::Corrupt("bảng đồng bộ lạ"))?;
    let change = match row.value {
        None => Change {
            entity,
            id: row.key,
            hlc,
            deleted: true,
            created_ms: wall_ms_i64(&ts),
            updated_ms: wall_ms_i64(&ts),
            fields: Map::new(),
        },
        v @ Some(_) => {
            let mut m = obj(v)?;
            let Some(Value::Object(fields)) = m.remove("fields") else {
                return Err(Error::Corrupt("giá trị đồng bộ sai định dạng"));
            };
            Change {
                entity,
                id: row.key,
                hlc,
                deleted: false,
                created_ms: int(&m, "created_ms")?,
                updated_ms: int(&m, "updated_ms")?,
                fields,
            }
        }
    };
    Ok(LogRow::Record(change))
}

impl RowStore for CoreRowStore {
    fn log_id(&self) -> String {
        self.log_id.clone()
    }

    fn get(&self, table: &str, key: &str) -> Option<Row> {
        let s = self.lock().ok()?;
        s.log_get(table, key).ok().flatten().and_then(to_row)
    }

    fn put(&self, row: Row) -> Result<u64, Error> {
        self.put_batch(vec![row])?
            .pop()
            .ok_or(Error::Corrupt("thiếu dòng nhật ký đồng bộ"))
    }

    fn put_many(&self, rows: Vec<Row>) -> Result<Vec<u64>, Error> {
        self.put_batch(rows)
    }

    fn changes_after(&self, after: u64, limit: usize) -> Vec<(u64, Row)> {
        let Ok(s) = self.lock() else {
            return Vec::new();
        };
        s.log_after(after, limit)
            .unwrap_or_default()
            .into_iter()
            .filter_map(|(seq, r)| Some((seq, to_row(r)?)))
            .collect()
    }

    fn max_hlc(&self) -> Option<Hlc> {
        let s = self.lock().ok()?;
        s.max_hlc().ok().flatten().map(|t| to_link_hlc(&t))
    }

    fn cursor(&self, peer: &str) -> Option<Cursor> {
        let s = self.lock().ok()?;
        s.sync_cursor(peer).ok().flatten().map(|c| Cursor {
            log: c.log,
            seq: c.seq,
        })
    }

    fn set_cursor(&self, peer: &str, cursor: Cursor) -> Result<(), Error> {
        self.lock()?
            .set_sync_cursor(
                peer,
                &SyncCursor {
                    log: cursor.log,
                    seq: cursor.seq,
                },
            )
            .map_err(|e| core_err(&e))
    }

    fn purge_tombstones(&self, before_ms: u64) -> Result<usize, Error> {
        self.lock()?.purge_tombstones(before_ms).map_err(|e| core_err(&e))
    }
}

/// Mở `Node` TsuLink trên kho lõi. Bản ghi nằm ở kho SQLCipher của app; `data_dir` chỉ còn danh sách thiết bị đã ghép
/// đôi, `docs/`, `blobs/` (app không dùng) và được MÃ HOÁ có xác thực bằng `storage_key` (tsulink ADR-0007, HD-0020).
/// Thư mục rõ của bản cũ (`devices.json`) tự chuyển sang kho mã hoá ở lần mở đầu, tắt giữa chừng thì lần sau làm tiếp.
/// Khoá kho, danh tính thiết bị (`cert_der`, `key_pkcs8_der`) do app giữ trong kho bí mật hệ điều hành, không ghi cạnh dữ
/// liệu. Sai khoá hoặc `vault.json` bị sửa ⇒ [`Error::StorageKey`].
pub fn open_node(
    data_dir: PathBuf,
    alias: &str,
    store: Arc<CoreRowStore>,
    storage_key: &StorageKey,
    cert_der: &[u8],
    key_pkcs8_der: &[u8],
) -> Result<Arc<Node>, Error> {
    Node::open_with_store_encrypted(
        NodeConfig {
            data_dir,
            app: APP_ID.to_owned(),
            alias: alias.to_owned(),
            schema_version: u32::try_from(SCHEMA_VERSION).unwrap_or(u32::MAX),
        },
        store,
        storage_key,
        cert_der,
        key_pkcs8_der,
    )
}
