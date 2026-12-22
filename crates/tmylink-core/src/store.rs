//! Kho dữ liệu trên thiết bị: SQLite3MC lược đồ SQLCipher v4, migration có phiên bản, ghi có HLC + bia mộ + nhật ký
//! thao tác + chỉ mục tìm kiếm trong CÙNG một giao dịch (ADR-0004).

use std::path::Path;

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, ErrorCode, OpenFlags, OptionalExtension, Row, Transaction, params};
use serde_json::{Map, Value};
use unicode_normalization::UnicodeNormalization;

use crate::error::{Error, Invalid, Result};
use crate::hlc::{Hlc, NodeId, SystemClock, Timestamp, WallClock};
use crate::key::KeyProvider;
use crate::model::{Column, Content, Entity, Kind, Stored};
use crate::query::{Page, PageResult};
use crate::text;

/// Thuật toán mã hoá bắt buộc của tệp CSDL (ADR-0004 mục 2).
pub const CIPHER: &str = "sqlcipher";

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_initial",
        sql: include_str!("../migrations/0001_initial.sql"),
    },
    Migration {
        version: 2,
        name: "0002_packs_monitor",
        sql: include_str!("../migrations/0002_packs_monitor.sql"),
    },
    Migration {
        version: 3,
        name: "0003_monitor_e5",
        sql: include_str!("../migrations/0003_monitor_e5.sql"),
    },
    Migration {
        version: 4,
        name: "0004_sync_log",
        sql: include_str!("../migrations/0004_sync_log.sql"),
    },
    Migration {
        version: 5,
        name: "0005_giao_viec",
        sql: include_str!("../migrations/0005_giao_viec.sql"),
    },
    Migration {
        version: 6,
        name: "0006_dinh_kem_do_khan",
        sql: include_str!("../migrations/0006_dinh_kem_do_khan.sql"),
    },
    Migration {
        version: 7,
        name: "0007_danh_ba_he_thong",
        sql: include_str!("../migrations/0007_danh_ba_he_thong.sql"),
    },
];

/// Khoá cài đặt (đồng bộ) giữ tên đơn vị.
const UNIT_NAME: &str = "don_vi.ten";
/// Số ký tự tối đa của tên đơn vị.
pub const UNIT_NAME_MAX: usize = 200;

/// Phiên bản lược đồ cao nhất bản này hiểu.
pub const SCHEMA_VERSION: i64 = 7;

/// Thao tác ghi trong nhật ký.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Action {
    Create,
    Update,
    Delete,
}

impl Action {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Delete => "delete",
        }
    }
}

/// Kho dữ liệu đã mở khoá. Một kết nối; giao diện bọc trong khoá (Mutex) khi dùng nhiều luồng.
#[derive(Debug)]
pub struct Store {
    pub(crate) conn: Connection,
    pub(crate) hlc: Hlc,
}

impl Store {
    /// Mở (hoặc tạo nếu `create`) CSDL mã hoá tại `path` bằng khoá từ `keys`.
    pub fn open(path: &Path, keys: &dyn KeyProvider, create: bool) -> Result<Self> {
        Self::open_with_clock(path, keys, create, Box::new(SystemClock))
    }

    /// Như [`Store::open`], với nguồn giờ tuỳ chọn (kiểm thử).
    pub fn open_with_clock(
        path: &Path,
        keys: &dyn KeyProvider,
        create: bool,
        clock: Box<dyn WallClock>,
    ) -> Result<Self> {
        let conn = open_encrypted(path, keys, create)?;
        migrate(&conn)?;
        let node = if let Some(s) = meta_get(&conn, "node")? {
            s.parse()?
        } else {
            let n = NodeId::generate()?;
            meta_set(&conn, "node", &n.to_string())?;
            n
        };
        let last = meta_get(&conn, "hlc")?
            .map(|s| s.parse::<Timestamp>())
            .transpose()?;
        Ok(Self {
            conn,
            hlc: Hlc::new(clock, node, last),
        })
    }

    /// Phiên bản lược đồ của tệp.
    pub fn schema_version(&self) -> Result<i64> {
        Ok(self.conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
    }

    /// Mã nút (thiết bị) của kho này.
    #[must_use]
    pub fn node(&self) -> NodeId {
        self.hlc.node()
    }

    /// Tạo bản ghi mới (id UUIDv7).
    pub fn insert<T: Content>(&mut self, data: &T) -> Result<Stored<T>> {
        let id = uuid::Uuid::now_v7().to_string();
        self.write_local(&id, data, Action::Create)?;
        self.get(&id)?.ok_or_else(|| not_found(T::ENTITY, &id))
    }

    /// Thay toàn bộ nội dung bản ghi đang có.
    pub fn update<T: Content>(&mut self, id: &str, data: &T) -> Result<Stored<T>> {
        if !self.exists(T::ENTITY, id)? {
            return Err(not_found(T::ENTITY, id));
        }
        self.write_local(id, data, Action::Update)?;
        self.get(id)?.ok_or_else(|| not_found(T::ENTITY, id))
    }

    /// Xoá: để lại bia mộ (id + HLC), nội dung xoá trắng ngay, gỡ khỏi chỉ mục tìm kiếm.
    pub fn delete<T: Content>(&mut self, id: &str) -> Result<()> {
        self.delete_entity(T::ENTITY, id)
    }

    fn delete_entity(&mut self, entity: Entity, id: &str) -> Result<()> {
        if !self.exists(entity, id)? {
            return Err(not_found(entity, id));
        }
        let ts = self.hlc.tick();
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        upsert(&tx, entity, id, &ts.to_string(), None, now, now)?;
        audit(&tx, &ts, entity, id, Action::Delete, now)?;
        meta_set(&tx, "hlc", &ts.to_string())?;
        tx.commit()?;
        Ok(())
    }

    /// Đọc một bản ghi còn sống.
    pub fn get<T: Content>(&self, id: &str) -> Result<Option<Stored<T>>> {
        let e = T::ENTITY;
        let sql = format!(
            "SELECT {} FROM {} WHERE id = ?1 AND deleted = 0",
            select_list(e, ""),
            e.table()
        );
        self.conn
            .query_row(&sql, [id], |r| Ok(read_stored::<T>(r, e)))
            .optional()?
            .transpose()
    }

    /// Liệt kê bản ghi còn sống theo thứ tự mặc định của loại, có phân trang.
    pub fn list<T: Content>(&self, page: Page) -> Result<PageResult<Stored<T>>> {
        let e = T::ENTITY;
        let order = match e {
            Entity::Group | Entity::System => "sort_order, name, seq",
            Entity::Reminder => "done, remind_at_ms, seq",
            _ => "updated_ms DESC, seq DESC",
        };
        let total: i64 = self.conn.query_row(
            &format!("SELECT count(*) FROM {} WHERE deleted = 0", e.table()),
            [],
            |r| r.get(0),
        )?;
        let sql = format!(
            "SELECT {} FROM {} WHERE deleted = 0 ORDER BY {order} LIMIT ?1 OFFSET ?2",
            select_list(e, ""),
            e.table()
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let items = stmt
            .query_map(
                params![page.size(), i64::try_from(page.offset()).unwrap_or(i64::MAX)],
                |r| Ok(read_stored::<T>(r, e)),
            )?
            .map(|x| x?)
            .collect::<Result<Vec<_>>>()?;
        Ok(PageResult::new(items, total, page))
    }

    /// Ghi cài đặt đồng bộ `key` (dạng `[a-z0-9._-]{1,64}`).
    pub fn set_setting(&mut self, key: &str, value: &str) -> Result<()> {
        check_setting_key(key)?;
        let exists = self.exists(Entity::Setting, key)?;
        let mut m = Map::new();
        m.insert("value".into(), Value::String(value.to_owned()));
        let values = to_values(Entity::Setting, &m)?;
        let action = if exists { Action::Update } else { Action::Create };
        self.write_values(Entity::Setting, key, &values, action)
    }

    /// Đọc cài đặt.
    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE id = ?1 AND deleted = 0",
                [key],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Tên đơn vị ở đầu bảng theo dõi (ADR-0019 mục 2.4 điểm 9): người dùng đặt trong Cài đặt; chưa đặt ⇒ tên trong gói cấu hình cài gần nhất.
    pub fn unit_name(&self) -> Result<String> {
        if let Some(v) = self.setting(UNIT_NAME)? {
            return Ok(v);
        }
        let latest = self.installed_packs()?.into_iter().max_by_key(|p| p.installed_ms);
        let Some(p) = latest else {
            return Ok(String::new());
        };
        let id = crate::pack_store::record_id(&p.pack_id, "unit", "");
        Ok(self
            .get::<crate::model::Unit>(&id)?
            .map(|u| u.data.name)
            .unwrap_or_default())
    }

    /// Đặt tên đơn vị (bỏ khoảng trắng thừa; rỗng ⇒ bảng để trống tên đơn vị, không quay về tên trong gói).
    pub fn set_unit_name(&mut self, name: &str) -> Result<()> {
        let name: String = name
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .nfc()
            .collect();
        if name.chars().any(char::is_control) {
            return Err(Error::invalid("unit_name", Invalid::Format));
        }
        if name.chars().count() > UNIT_NAME_MAX {
            return Err(Error::invalid(
                "unit_name",
                Invalid::TooLong { max: UNIT_NAME_MAX },
            ));
        }
        self.set_setting(UNIT_NAME, &name)
    }

    /// Xoá cài đặt (bia mộ).
    pub fn delete_setting(&mut self, key: &str) -> Result<()> {
        self.delete_entity(Entity::Setting, key)
    }

    pub(crate) fn now_ms(&self) -> i64 {
        i64::try_from(self.hlc.wall_ms()).unwrap_or(i64::MAX)
    }

    pub(crate) fn exists(&self, entity: Entity, id: &str) -> Result<bool> {
        let sql = format!("SELECT 1 FROM {} WHERE id = ?1 AND deleted = 0", entity.table());
        Ok(self.conn.query_row(&sql, [id], |_| Ok(())).optional()?.is_some())
    }

    /// Tạo nhiều bản ghi trong MỘT giao dịch (nhập sổ từ tệp): một bản ghi lỗi ⇒ không ghi bản nào. Tham chiếu chỉ
    /// được trỏ tới bản ghi đã có trước lô. Trả về id theo thứ tự đầu vào.
    pub fn insert_many<T: Content>(&mut self, items: &[T]) -> Result<Vec<String>> {
        let rows = items
            .iter()
            .map(|d| Ok((uuid::Uuid::now_v7().to_string(), self.prepare(d, None)?)))
            .collect::<Result<Vec<_>>>()?;
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        let mut last = None;
        for (id, values) in &rows {
            let ts = self.hlc.tick();
            upsert(&tx, T::ENTITY, id, &ts.to_string(), Some(values), now, now)?;
            audit(&tx, &ts, T::ENTITY, id, Action::Create, now)?;
            last = Some(ts);
        }
        if let Some(ts) = last {
            meta_set(&tx, "hlc", &ts.to_string())?;
        }
        tx.commit()?;
        Ok(rows.into_iter().map(|(id, _)| id).collect())
    }

    /// Kiểm nghiệp vụ + tham chiếu + chuyển thành giá trị cột.
    pub(crate) fn prepare<T: Content>(&self, data: &T, old: Option<&T>) -> Result<Vec<SqlValue>> {
        data.check_on_save(old)?;
        for (field, target, rid) in data.references() {
            if !self.exists(target, rid)? {
                return Err(Error::BrokenReference { field });
            }
        }
        let Value::Object(map) = serde_json::to_value(data)? else {
            return Err(Error::InvalidChange("fields"));
        };
        to_values(T::ENTITY, &map)
    }

    fn write_local<T: Content>(&mut self, id: &str, data: &T, action: Action) -> Result<()> {
        let old = match action {
            Action::Update => self.get::<T>(id)?.map(|s| s.data),
            _ => None,
        };
        let values = self.prepare(data, old.as_ref())?;
        self.write_values(T::ENTITY, id, &values, action)
    }

    fn write_values(&mut self, entity: Entity, id: &str, values: &[SqlValue], action: Action) -> Result<()> {
        let ts = self.hlc.tick();
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        upsert(&tx, entity, id, &ts.to_string(), Some(values), now, now)?;
        audit(&tx, &ts, entity, id, action, now)?;
        meta_set(&tx, "hlc", &ts.to_string())?;
        tx.commit()?;
        Ok(())
    }
}

pub(crate) fn not_found(entity: Entity, id: &str) -> Error {
    Error::NotFound {
        entity,
        id: id.to_owned(),
    }
}

pub(crate) fn check_setting_key(key: &str) -> Result<()> {
    let ok = !key.is_empty()
        && key.len() <= 64
        && key
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'));
    if ok {
        Ok(())
    } else {
        Err(Error::invalid("id", Invalid::Format))
    }
}

/// Mở (hoặc tạo nếu `create`) một tệp SQLite3MC lược đồ SQLCipher v4 bằng khoá từ `keys`, kiểm khoá đúng và thư viện thật
/// sự mã hoá, đặt PRAGMA an toàn (WAL, `secure_delete`, `trusted_schema = OFF`). KHÔNG chạy migration: dùng chung cho
/// [`Store`] và các kho mã hoá khác (bản đệm chế độ Đơn vị của `tmylink-sync`), mỗi kho tự quản lược đồ của mình.
pub fn open_encrypted(path: &Path, keys: &dyn KeyProvider, create: bool) -> Result<Connection> {
    if !create && !path.exists() {
        return Err(Error::DatabaseMissing);
    }
    let mut flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if create {
        flags |= OpenFlags::SQLITE_OPEN_CREATE;
    }
    let conn = Connection::open_with_flags(path, flags)?;
    {
        // Khoá chỉ sống trong khối này; chuỗi PRAGMA được xoá về 0 khi ra khỏi khối.
        let key = keys.load_or_create()?;
        conn.execute_batch("PRAGMA cipher = 'sqlcipher'; PRAGMA legacy = 4;")?;
        conn.execute_batch(&key.pragma())?;
    }
    // Đọc thử: sai khoá / tệp không mã hoá / tệp rác đều ra SQLITE_NOTADB.
    let probe = conn.query_row("SELECT count(*) FROM sqlite_schema", [], |r| r.get::<_, i64>(0));
    if let Err(e) = probe {
        return Err(match e.sqlite_error_code() {
            Some(ErrorCode::NotADatabase) => Error::WrongKeyOrNotDatabase,
            _ => e.into(),
        });
    }
    // SQLite gốc (bản vá `third_party/libsqlite3-sys` không được nạp, vd. rusqlite kéo libsqlite3-sys mới hơn) không biết
    // `PRAGMA cipher` nên trả 0 dòng: báo rõ thay vì `QueryReturnedNoRows` - và KHÔNG bao giờ mở kho không mã hoá.
    let cipher: String = conn
        .query_row("PRAGMA cipher", [], |r| r.get(0))
        .optional()?
        .unwrap_or_else(|| "không có (SQLite không hỗ trợ mã hoá)".to_owned());
    if cipher != CIPHER {
        return Err(Error::WrongCipher(cipher));
    }
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA trusted_schema = OFF;
         PRAGMA foreign_keys = OFF; PRAGMA secure_delete = ON; PRAGMA cache_size = -32768;
         -- 32 MiB trang đã giải mã trong RAM: không có thì mỗi truy vấn giải mã lại trang (đo ở ADR-0004 mục 6).",
    )?;
    // App và tác vụ giám sát nền của Android (WorkManager, isolate riêng) có thể cùng mở kho: chờ khoá ghi thay vì
    // trả `SQLITE_BUSY` ngay (giao dịch của lõi đều ngắn).
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if current > SCHEMA_VERSION {
        return Err(Error::SchemaTooNew {
            found: current,
            supported: SCHEMA_VERSION,
        });
    }
    for m in MIGRATIONS.iter().filter(|m| m.version > current) {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(m.sql)?;
        tx.execute_batch(&format!("PRAGMA user_version = {}", m.version))?;
        meta_set(&tx, &format!("migration.{:04}", m.version), m.name)?;
        tx.commit()?;
    }
    Ok(())
}

pub(crate) fn meta_get(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
        .optional()?)
}

pub(crate) fn meta_set(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}

/// Danh sách cột SELECT: id, hlc, created_ms, updated_ms, rồi cột nội dung theo thứ tự khai báo.
pub(crate) fn select_list(entity: Entity, prefix: &str) -> String {
    let mut s = format!("{prefix}id, {prefix}hlc, {prefix}created_ms, {prefix}updated_ms");
    for c in entity.columns() {
        s.push_str(", ");
        s.push_str(prefix);
        s.push_str(c.name);
    }
    s
}

/// Đọc cột nội dung (bắt đầu từ chỉ số `offset`) thành đối tượng JSON theo kiểu cột.
pub(crate) fn read_fields(row: &Row<'_>, entity: Entity, offset: usize) -> Result<Map<String, Value>> {
    let mut m = Map::new();
    for (i, c) in entity.columns().iter().enumerate() {
        let v = match (c.kind, row.get_ref(offset + i)?) {
            (_, ValueRef::Null) => Value::Null,
            (Kind::Bool, ValueRef::Integer(n)) => Value::Bool(n != 0),
            (_, ValueRef::Integer(n)) => Value::from(n),
            (_, ValueRef::Text(t)) => Value::String(String::from_utf8_lossy(t).into_owned()),
            _ => return Err(Error::InvalidChange("column type")),
        };
        m.insert(c.name.to_owned(), v);
    }
    Ok(m)
}

pub(crate) fn read_stored<T: Content>(row: &Row<'_>, entity: Entity) -> Result<Stored<T>> {
    let fields = read_fields(row, entity, 4)?;
    Ok(Stored {
        id: row.get(0)?,
        hlc: row.get(1)?,
        created_ms: row.get(2)?,
        updated_ms: row.get(3)?,
        data: serde_json::from_value(Value::Object(fields))?,
    })
}

/// Kiểm nghiệp vụ + độ dài cột của một bản ghi mà không ghi (nhập tệp báo lỗi theo dòng trước khi ghi cả lô).
/// Không kiểm tham chiếu (cần CSDL) - `insert`/`insert_many` vẫn kiểm lại đầy đủ.
pub fn validate<T: Content>(data: &T) -> Result<()> {
    data.check_on_save(None)?;
    let Value::Object(map) = serde_json::to_value(data)? else {
        return Err(Error::InvalidChange("fields"));
    };
    to_values(T::ENTITY, &map).map(drop)
}

/// Kiểm và chuyển đối tượng JSON thành giá trị cột (theo thứ tự [`Entity::columns`]). Chuỗi chuẩn hoá NFC.
pub(crate) fn to_values(entity: Entity, map: &Map<String, Value>) -> Result<Vec<SqlValue>> {
    let cols = entity.columns();
    if map.len() != cols.len() {
        return Err(Error::InvalidChange("fields"));
    }
    cols.iter()
        .map(|c| to_value(c, map.get(c.name).ok_or(Error::InvalidChange("fields"))?))
        .collect()
}

fn to_value(c: &Column, v: &Value) -> Result<SqlValue> {
    let text = |s: &str| -> Result<SqlValue> {
        let s: String = s.nfc().collect();
        if s.chars().count() > c.max {
            return Err(Error::invalid(c.name, Invalid::TooLong { max: c.max }));
        }
        if c.kind == Kind::RequiredText && s.trim().is_empty() {
            return Err(Error::invalid(c.name, Invalid::Empty));
        }
        Ok(SqlValue::Text(s))
    };
    match (c.kind, v) {
        (Kind::Text | Kind::RequiredText | Kind::OptText, Value::String(s)) => text(s),
        (Kind::OptText, Value::Null) => Ok(SqlValue::Null),
        (Kind::Int, Value::Number(n)) => n
            .as_i64()
            .map(SqlValue::Integer)
            .ok_or(Error::invalid(c.name, Invalid::OutOfRange)),
        (Kind::Bool, Value::Bool(b)) => Ok(SqlValue::Integer(i64::from(*b))),
        _ => Err(Error::invalid(c.name, Invalid::Format)),
    }
}

fn tombstone_values(entity: Entity) -> Vec<SqlValue> {
    entity
        .columns()
        .iter()
        .map(|c| match c.kind {
            Kind::Text | Kind::RequiredText => SqlValue::Text(String::new()),
            Kind::OptText => SqlValue::Null,
            Kind::Int | Kind::Bool => SqlValue::Integer(0),
        })
        .collect()
}

/// Ghi một dòng (tạo hoặc thay), `values = None` là bia mộ. Cập nhật chỉ mục FTS trong cùng giao dịch.
pub(crate) fn upsert(
    tx: &Transaction<'_>,
    entity: Entity,
    id: &str,
    hlc: &str,
    values: Option<&[SqlValue]>,
    created_ms: i64,
    updated_ms: i64,
) -> Result<()> {
    let cols = entity.columns();
    let names: Vec<&str> = cols.iter().map(|c| c.name).collect();
    let placeholders: Vec<String> = (0..cols.len()).map(|i| format!("?{}", i + 6)).collect();
    let updates: Vec<String> = names.iter().map(|n| format!("{n} = excluded.{n}")).collect();
    let sql = format!(
        "INSERT INTO {t} (id, hlc, deleted, created_ms, updated_ms, {names}) VALUES (?1, ?2, ?3, ?4, ?5, {ph})
         ON CONFLICT(id) DO UPDATE SET hlc = excluded.hlc, deleted = excluded.deleted,
           updated_ms = excluded.updated_ms, {updates}
         RETURNING seq",
        t = entity.table(),
        names = names.join(", "),
        ph = placeholders.join(", "),
        updates = updates.join(", "),
    );
    let tomb;
    let vals = if let Some(v) = values {
        v
    } else {
        tomb = tombstone_values(entity);
        &tomb
    };
    let mut p: Vec<SqlValue> = vec![
        SqlValue::Text(id.to_owned()),
        SqlValue::Text(hlc.to_owned()),
        SqlValue::Integer(i64::from(values.is_none())),
        SqlValue::Integer(created_ms),
        SqlValue::Integer(updated_ms),
    ];
    p.extend_from_slice(vals);
    let seq: i64 = tx
        .prepare_cached(&sql)?
        .query_row(rusqlite::params_from_iter(p), |r| r.get(0))?;
    if let Some(fts) = entity.fts_table() {
        tx.prepare_cached(&format!("DELETE FROM {fts} WHERE rowid = ?1"))?
            .execute([seq])?;
        if values.is_some() {
            let parts = entity.fts_columns().iter().filter_map(|f| {
                let i = names.iter().position(|n| n == f)?;
                match &vals[i] {
                    SqlValue::Text(s) => Some(s.as_str()),
                    _ => None,
                }
            });
            let body = text::index_text(parts);
            tx.prepare_cached(&format!("INSERT INTO {fts} (rowid, body) VALUES (?1, ?2)"))?
                .execute(params![seq, body])?;
        }
    }
    Ok(())
}

pub(crate) fn audit(
    tx: &Transaction<'_>,
    ts: &Timestamp,
    entity: Entity,
    id: &str,
    action: Action,
    now: i64,
) -> Result<()> {
    tx.prepare_cached(
        "INSERT INTO audit_log (hlc, device, entity, row_id, action, at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?
    .execute(params![
        ts.to_string(),
        ts.node.to_string(),
        entity.table(),
        id,
        action.as_str(),
        now
    ])?;
    Ok(())
}
