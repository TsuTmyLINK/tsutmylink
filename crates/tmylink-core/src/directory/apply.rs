//! Đưa bản phát Danh bạ hệ thống vào kho trên máy và ghép với mục của gói `.tmypack` (ADR-0019 mục 2.4 điểm 5, 7).
//!
//! Nội dung bản phát nằm ở bảng riêng KHÔNG đồng bộ (`migrations/0007`); ghim và giám sát nằm ở `settings`, chỉ ghi theo lựa chọn của người dùng
//! (hoặc đánh dấu giám sát lúc cài gói, giữ ghim lúc gỡ gói); chưa có thì view suy từ mục gói trùng liên kết. Nhờ vậy áp bản phát không bao giờ đè lựa chọn của người dùng, kể cả giữa các máy
//! giữ bản phát khác nhau hay khi khôi phục sao lưu. Mọi chỗ đọc danh bạ dùng view `directory_systems`.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Map, Value};
use unicode_normalization::UnicodeNormalization;

use super::Directory;
use crate::error::{Error, Result};
use crate::model::{Entity, Group, Stored, System};
use crate::pack_store::record_id;
use crate::store::{Action, Store, audit, meta_set, read_stored, select_list, to_values, upsert};
use crate::text;

/// Dấu nguồn (`System::pack_id`) của mục lấy từ bản phát. `@` không hợp lệ trong mã gói nên không gói nào mang được dấu này.
pub const SOURCE: &str = "@danhba";
const PIN: &str = "danhba.ghim.";
const MONITOR: &str = "danhba.giamsat.";
/// "Hệ thống của tôi" (ADR-0028): `1` đã chọn, `0` đã bỏ. Dùng cho MỌI mục (cả mục gói, mục tự thêm), không chỉ mục bản phát.
const MINE: &str = "danhba.cuatoi.";

type GroupRow = (String, String, String, i64);

#[derive(Debug, PartialEq, Eq)]
struct EntryRow {
    id: String,
    group_id: Option<String>,
    name: String,
    url: String,
    description: String,
    keywords: String,
    sso: bool,
    sort_order: i64,
}

/// Mục gói đang sống, ứng viên ghép.
struct PackRow {
    id: String,
    url: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Merge {
    url: String,
    entry_id: String,
    same_url: bool,
}

impl Store {
    /// Đưa danh bạ trên máy về đúng nội dung `d` trong MỘT giao dịch. Trả `false` khi không có gì đổi (không ghi). Gọi lại sau khi cài gói,
    /// đồng bộ hoặc khôi phục để ghép các mục gói mới tới.
    ///
    /// Mục gói trùng liên kết bị ẨN (không xoá), mục bản phát thừa hưởng ghim (và giám sát khi liên kết trùng) của nó tới khi người dùng chọn khác; mục bản phát mất đi thì mục gói hiện lại.
    pub fn apply_system_directory(&mut self, d: &Directory) -> Result<bool> {
        let (groups, entries) = rows_of(d);
        let content_changed = self.danhba_groups()? != groups || self.danhba_entries()? != entries;
        let packs = self.pack_rows()?;
        let before = self.merges()?;
        let after = plan_merges(&entries, &packs, &before);
        if !content_changed && before == after {
            return Ok(false);
        }
        let tx = self.conn.transaction()?;
        if content_changed {
            write_content(&tx, &groups, &entries)?;
            let mut seen =
                tx.prepare_cached("INSERT OR IGNORE INTO danhba_seen (entry_id, host) VALUES (?1, ?2)")?;
            for e in &entries {
                seen.execute(params![e.id, host_of(&e.url)])?;
            }
        }
        tx.execute("DELETE FROM danhba_merged", [])?;
        for p in &packs {
            let Some(m) = after.get(&p.id) else { continue };
            tx.execute(
                "INSERT INTO danhba_merged (system_id, url, entry_id, same_url) VALUES (?1, ?2, ?3, ?4)",
                params![p.id, m.url, m.entry_id, m.same_url],
            )?;
            if before.get(&p.id) == Some(m) || !m.same_url {
                continue;
            }
            // Vừa trùng liên kết: lịch sử kiểm theo sang mục bản phát.
            tx.execute(
                "UPDATE OR IGNORE monitor_checks SET system_id = ?2 WHERE system_id = ?1",
                [&p.id, &m.entry_id],
            )?;
            tx.execute("DELETE FROM monitor_checks WHERE system_id = ?1", [&p.id])?;
        }
        tx.commit()?;
        Ok(true)
    }

    /// Mục bản phát đang trỏ tới tên miền khác tên miền người dùng đã thấy: mã mục ⇒ tên miền CŨ. Qua nhiều bản phát vẫn so với tên miền
    /// người dùng thấy lần cuối, không phải với bản liền trước.
    pub fn moved_systems(&self) -> Result<HashMap<String, String>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT d.id, d.url, n.host FROM danhba_systems d JOIN danhba_seen n ON n.entry_id = d.id",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        let mut moved = HashMap::new();
        for row in rows {
            let (id, url, host) = row?;
            if host_of(&url) != host {
                moved.insert(id, host);
            }
        }
        Ok(moved)
    }

    /// Người dùng xác nhận đã thấy liên kết `url` của mục `id`. `false` ⇒ không ghi: mục không còn, hoặc bản phát vừa đổi liên kết
    /// khác với liên kết người dùng nhìn thấy lúc bấm.
    pub fn acknowledge_system(&mut self, id: &str, url: &str) -> Result<bool> {
        let n = self.conn.execute(
            "UPDATE danhba_seen SET host = ?3 WHERE entry_id = ?1
             AND EXISTS (SELECT 1 FROM danhba_systems d WHERE d.id = ?1 AND d.url = ?2)",
            params![id, url, host_of(url)],
        )?;
        Ok(n > 0)
    }

    /// Mọi nhóm người dùng thấy (của gói và của bản phát), theo thứ tự hiển thị rồi tên.
    pub fn directory_groups(&self) -> Result<Vec<Stored<Group>>> {
        let sql = format!(
            "SELECT {} FROM groups WHERE deleted = 0
             UNION ALL SELECT id, '', 0, 0, NULL, name, icon, sort_order FROM danhba_groups
             ORDER BY sort_order, name, id",
            select_list(Entity::Group, "")
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let rows = stmt.query_map([], |r| Ok(read_stored::<Group>(r, Entity::Group)))?;
        rows.map(|r| r?).collect()
    }

    /// Mọi hệ thống người dùng thấy, theo thứ tự hiển thị rồi tên.
    pub fn directory_systems(&self) -> Result<Vec<Stored<System>>> {
        let sql = format!(
            "SELECT {} FROM directory_systems ORDER BY sort_order, name, id",
            select_list(Entity::System, "")
        );
        let mut stmt = self.conn.prepare_cached(&sql)?;
        let rows = stmt.query_map([], |r| Ok(read_stored::<System>(r, Entity::System)))?;
        rows.map(|r| r?).collect()
    }

    /// Một hệ thống người dùng thấy.
    pub fn directory_system(&self, id: &str) -> Result<Option<Stored<System>>> {
        let sql = format!(
            "SELECT {} FROM directory_systems WHERE id = ?1",
            select_list(Entity::System, "")
        );
        self.conn
            .query_row(&sql, [id], |r| Ok(read_stored::<System>(r, Entity::System)))
            .optional()?
            .transpose()
    }

    /// Ghim / bỏ ghim. `None` ⇒ không có hệ thống này.
    pub fn set_system_pinned(&mut self, id: &str, on: bool) -> Result<Option<Stored<System>>> {
        self.choose(id, PIN, on, |s| &mut s.pinned)
    }

    /// Bật/tắt giám sát một hệ thống. `None` ⇒ không có hệ thống này.
    pub fn set_system_monitor(&mut self, id: &str, on: bool) -> Result<Option<Stored<System>>> {
        self.choose(id, MONITOR, on, |s| &mut s.monitor)
    }

    fn choose(
        &mut self,
        id: &str,
        prefix: &str,
        on: bool,
        flag: impl Fn(&mut System) -> &mut bool,
    ) -> Result<Option<Stored<System>>> {
        let Some(mut cur) = self.directory_system(id)? else {
            return Ok(None);
        };
        if *flag(&mut cur.data) == on {
            return Ok(Some(cur));
        }
        if cur.data.pack_id.as_deref() != Some(SOURCE) {
            *flag(&mut cur.data) = on;
            return self.update(id, &cur.data).map(Some);
        }
        let value = match (on, prefix) {
            (true, MONITOR) => cur.data.url.as_str(),
            (true, _) => "1",
            (false, MONITOR) => "",
            (false, _) => "0",
        };
        let setting = fields(&serde_json::json!({ "value": value }))?;
        let mut writes = vec![(
            Entity::Setting,
            format!("{prefix}{id}"),
            to_values(Entity::Setting, &setting)?,
        )];
        // Mục gói đang ẩn theo cùng lựa chọn, để khi hiện lại không bật thứ người dùng đã tắt và để lệnh tắt tới máy lệch bản phát. Riêng BẬT
        // giám sát chỉ lan sang mục gói cùng liên kết: đồng ý chỉ cho liên kết của mục bản phát, mục gói có thể đang giữ liên kết khác.
        {
            let only_same = on && prefix == MONITOR;
            let hidden: Vec<String> = self
                .conn
                .prepare_cached(
                    "SELECT system_id FROM danhba_hidden WHERE entry_id = ?1 AND (?2 = 0 OR same_url = 1)",
                )?
                .query_map(params![id, only_same], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            for h in hidden {
                if let Some(mut s) = self.get::<System>(&h)?
                    && *flag(&mut s.data) != on
                {
                    *flag(&mut s.data) = on;
                    let values = to_values(Entity::System, &fields(&serde_json::to_value(&s.data)?)?)?;
                    writes.push((Entity::System, h, values));
                }
            }
        }
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        for (entity, key, values) in &writes {
            let ts = self.hlc.tick();
            upsert(&tx, *entity, key, &ts.to_string(), Some(values), now, now)?;
            audit(&tx, &ts, *entity, key, Action::Update, now)?;
            meta_set(&tx, "hlc", &ts.to_string())?;
        }
        tx.commit()?;
        self.directory_system(id)
    }

    /// Mã các hệ thống người dùng chọn là của mình, chỉ những mục đang thấy, theo thứ tự hiển thị. Mục bản phát chưa có lựa chọn riêng thì
    /// theo mục gói đang ẩn sau nó.
    pub fn my_systems(&self) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT s.id FROM directory_systems s
             WHERE coalesce(
               (SELECT t.value = '1' FROM settings t WHERE t.id = ?1 || s.id AND t.deleted = 0),
               (SELECT max(t.value = '1') FROM danhba_hidden h JOIN settings t ON t.id = ?1 || h.system_id AND t.deleted = 0
                WHERE h.entry_id = s.id), 0)
             ORDER BY s.sort_order, s.name, s.id",
        )?;
        let rows = stmt.query_map([MINE], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Thêm / bớt hệ thống của tôi trong MỘT giao dịch. Chỉ nhận phần THAY ĐỔI, không nhận cả danh sách: mỗi hệ thống một bản ghi, nên hai
    /// máy cùng sửa hai mục khác nhau thì giữ cả hai. Mã không có trong danh bạ thì bỏ qua. Trả về số mục đổi.
    pub fn change_my_systems(&mut self, add: &[String], remove: &[String]) -> Result<usize> {
        let current: HashSet<String> = self.my_systems()?.into_iter().collect();
        let known: HashSet<String> = self.directory_systems()?.into_iter().map(|s| s.id).collect();
        let mut wanted: BTreeMap<&str, bool> = BTreeMap::new();
        for (ids, on) in [(add, true), (remove, false)] {
            for id in ids {
                wanted.insert(id, on);
            }
        }
        wanted.retain(|id, on| known.contains(*id) && current.contains(*id) != *on);
        let mut writes = Vec::new();
        for (id, on) in &wanted {
            let setting = fields(&serde_json::json!({ "value": if *on { "1" } else { "0" } }))?;
            let values = to_values(Entity::Setting, &setting)?;
            // Mục gói đang ẩn theo cùng lựa chọn, để khi nó hiện lại người dùng không phải chọn lần nữa.
            let hidden: Vec<String> = self
                .conn
                .prepare_cached("SELECT system_id FROM danhba_hidden WHERE entry_id = ?1")?
                .query_map([id], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            for h in std::iter::once((*id).to_owned()).chain(hidden) {
                writes.push((format!("{MINE}{h}"), values.clone()));
            }
        }
        if writes.is_empty() {
            return Ok(0);
        }
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        for (key, values) in &writes {
            let ts = self.hlc.tick();
            upsert(&tx, Entity::Setting, key, &ts.to_string(), Some(values), now, now)?;
            audit(&tx, &ts, Entity::Setting, key, Action::Update, now)?;
            meta_set(&tx, "hlc", &ts.to_string())?;
        }
        tx.commit()?;
        Ok(wanted.len())
    }

    /// Người dùng vừa cài mới một mục gói và đánh dấu giám sát liên kết `url`: ghi thành lựa chọn của mục bản phát cùng liên kết, kẻo lần
    /// tắt trước đây che mất.
    pub(crate) fn confirm_monitor(&mut self, url: &str) -> Result<()> {
        let key = url_key(url);
        let found = self
            .danhba_entries()?
            .into_iter()
            .find(|e| url_key(&e.url) == key);
        if let Some(e) = found {
            self.set_setting(&format!("{MONITOR}{}", e.id), &e.url)?;
        }
        Ok(())
    }

    /// Sắp gỡ gói: mục bản phát đang ghim nhờ mục gói thì giữ ghim. Giám sát không giữ: quyền của gói cũng mất theo.
    pub(crate) fn keep_pins_of(&mut self, pack_id: &str) -> Result<()> {
        let keys: Vec<String> = self
            .conn
            .prepare_cached(
                "SELECT DISTINCT ?2 || h.entry_id FROM danhba_hidden h WHERE h.pack_id = ?1 AND h.pinned = 1
                 AND NOT EXISTS (SELECT 1 FROM settings t WHERE t.id = ?2 || h.entry_id AND t.deleted = 0)",
            )?
            .query_map([pack_id, PIN], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for k in keys {
            self.set_setting(&k, "1")?;
        }
        Ok(())
    }

    /// Sắp gỡ gói: mục bản phát đang là "của tôi" nhờ mục gói thì giữ lựa chọn đó.
    pub(crate) fn keep_mine_of(&mut self, pack_id: &str) -> Result<()> {
        let keys: Vec<String> = self
            .conn
            .prepare_cached(
                "SELECT DISTINCT ?2 || h.entry_id FROM danhba_hidden h
                 JOIN settings c ON c.id = ?2 || h.system_id AND c.deleted = 0 AND c.value = '1'
                 WHERE h.pack_id = ?1
                 AND NOT EXISTS (SELECT 1 FROM settings t WHERE t.id = ?2 || h.entry_id AND t.deleted = 0)",
            )?
            .query_map([pack_id, MINE], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for k in keys {
            self.set_setting(&k, "1")?;
        }
        Ok(())
    }

    fn danhba_groups(&self) -> Result<Vec<GroupRow>> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT id, name, icon, sort_order FROM danhba_groups ORDER BY sort_order")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn danhba_entries(&self) -> Result<Vec<EntryRow>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT id, group_id, name, url, description, keywords, sso, sort_order FROM danhba_systems ORDER BY sort_order",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(EntryRow {
                id: r.get(0)?,
                group_id: r.get(1)?,
                name: r.get(2)?,
                url: r.get(3)?,
                description: r.get(4)?,
                keywords: r.get(5)?,
                sso: r.get(6)?,
                sort_order: r.get(7)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Mục của gói đang sống. Mục người dùng tự thêm (`pack_id` rỗng) không bao giờ bị ghép.
    fn pack_rows(&self) -> Result<Vec<PackRow>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT id, url FROM systems WHERE deleted = 0 AND pack_id IS NOT NULL ORDER BY seq",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(PackRow {
                id: r.get(0)?,
                url: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn merges(&self) -> Result<HashMap<String, Merge>> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT system_id, url, entry_id, same_url FROM danhba_merged")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get(0)?,
                Merge {
                    url: r.get(1)?,
                    entry_id: r.get(2)?,
                    same_url: r.get(3)?,
                },
            ))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

/// Dòng cần có cho bản phát, đã xếp theo thứ tự hiển thị: nhóm theo `thu_tu`; mục theo nhóm rồi `thu_tu`, mục không nhóm ở cuối.
fn rows_of(d: &Directory) -> (Vec<GroupRow>, Vec<EntryRow>) {
    let mut groups: Vec<_> = d.groups.iter().collect();
    groups.sort_by_key(|g| g.thu_tu);
    let rank: HashMap<&str, usize> = groups
        .iter()
        .enumerate()
        .map(|(i, g)| (g.khoa.as_str(), i))
        .collect();
    let mut entries: Vec<_> = d.entries.iter().collect();
    entries.sort_by_key(|e| {
        let group = e.nhom.as_deref().and_then(|k| rank.get(k)).copied();
        (group.unwrap_or(usize::MAX), e.thu_tu)
    });
    let groups = (0..)
        .zip(groups)
        .map(|(i, g)| {
            (
                record_id(SOURCE, "group", &g.khoa),
                g.ten.clone(),
                g.bieu_tuong.clone(),
                i,
            )
        })
        .collect();
    let entries = (0..)
        .zip(entries)
        .map(|(i, e)| EntryRow {
            id: record_id(SOURCE, "system", &e.khoa),
            group_id: e.nhom.as_ref().map(|g| record_id(SOURCE, "group", g)),
            name: e.ten.clone(),
            // `settings` lưu chữ dạng NFC: liên kết phải cùng dạng thì mới so được với liên kết lúc bật giám sát.
            url: e.url.nfc().collect(),
            description: e.mo_ta.clone(),
            keywords: e.tu_khoa.join("\n"),
            sso: e.sso,
            sort_order: i,
        })
        .collect();
    (groups, entries)
}

/// Mục gói nào ẩn sau mục bản phát nào: trùng liên kết, hoặc đã ghép từ trước (gói vẫn giữ liên kết cũ) và mục bản phát còn - quản trị
/// viên sửa liên kết trên web thì liên kết cũ trong gói không hiện lại thành mục thứ hai. Hai mục bản phát cùng liên kết thì giữ chỗ đã ghép.
fn plan_merges(
    entries: &[EntryRow],
    packs: &[PackRow],
    before: &HashMap<String, Merge>,
) -> HashMap<String, Merge> {
    let mut first: HashMap<String, &str> = HashMap::with_capacity(entries.len());
    let mut keys: HashMap<&str, String> = HashMap::with_capacity(entries.len());
    for e in entries {
        let key = url_key(&e.url);
        first.entry(key.clone()).or_insert(&e.id);
        keys.insert(&e.id, key);
    }
    packs
        .iter()
        .filter_map(|p| {
            let key = url_key(&p.url);
            let old = before
                .get(&p.id)
                .filter(|m| m.url == p.url && keys.contains_key(m.entry_id.as_str()));
            let same = old
                .map(|m| m.entry_id.as_str())
                .filter(|id| keys.get(id) == Some(&key))
                .or_else(|| first.get(&key).copied());
            let entry_id = same.or_else(|| old.map(|m| m.entry_id.as_str()))?;
            let m = Merge {
                url: p.url.clone(),
                entry_id: entry_id.to_owned(),
                same_url: same.is_some(),
            };
            Some((p.id.clone(), m))
        })
        .collect()
}

fn write_content(tx: &Transaction<'_>, groups: &[GroupRow], entries: &[EntryRow]) -> Result<()> {
    tx.execute_batch(
        "DELETE FROM danhba_groups; DELETE FROM danhba_systems; INSERT INTO danhba_fts (danhba_fts) VALUES ('delete-all');",
    )?;
    let mut group =
        tx.prepare_cached("INSERT INTO danhba_groups (id, name, icon, sort_order) VALUES (?1, ?2, ?3, ?4)")?;
    for (id, name, icon, order) in groups {
        group.execute(params![id, name, icon, order])?;
    }
    let mut system = tx.prepare_cached(
        "INSERT INTO danhba_systems (id, group_id, name, url, description, keywords, sso, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )?;
    let mut fts = tx.prepare_cached("INSERT INTO danhba_fts (rowid, body) VALUES (?1, ?2)")?;
    for e in entries {
        let seq = system.insert(params![
            e.id,
            e.group_id,
            e.name,
            e.url,
            e.description,
            e.keywords,
            e.sso,
            e.sort_order
        ])?;
        let body = text::index_text([e.name.as_str(), &e.description, &e.url, &e.keywords]);
        fts.execute(params![seq, body])?;
    }
    Ok(())
}

fn fields(v: &Value) -> Result<Map<String, Value>> {
    v.as_object().cloned().ok_or(Error::InvalidChange("fields"))
}

/// Tách `máy chủ[:cổng]` và phần còn lại của liên kết.
fn split_authority(url: &str) -> (&str, &str) {
    let rest = url.strip_prefix("https://").unwrap_or(url);
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    rest.split_at(end)
}

/// Tên miền của liên kết (chữ thường, không cổng). Bộ kiểm bản phát đã chặn `userinfo` và địa chỉ IP.
fn host_of(url: &str) -> String {
    let (authority, _) = split_authority(url);
    let host = authority.split_once(':').map_or(authority, |(h, _)| h);
    host.to_lowercase()
}

/// Khoá so trùng liên kết: máy chủ không phân biệt hoa thường, bỏ cổng mặc định, đường dẫn rỗng = `/`. Phần còn lại so đúng từng ký tự.
fn url_key(url: &str) -> String {
    let (authority, path) = split_authority(url);
    let authority = authority.to_ascii_lowercase();
    let host = authority.strip_suffix(":443").unwrap_or(&authority);
    let slash = if path.starts_with('/') { "" } else { "/" };
    format!("{host}{slash}{path}")
}

#[cfg(test)]
mod tests {
    use super::{host_of, url_key};

    #[test]
    fn ten_mien_cua_lien_ket() {
        for url in [
            "https://a.example.vn",
            "https://A.Example.vn/x?y=https://b.vn",
            "https://a.example.vn:8443/",
            "https://a.example.vn?q=1",
        ] {
            assert_eq!(host_of(url), "a.example.vn", "{url}");
        }
        assert_eq!(host_of("https://b.a.example.vn/"), "b.a.example.vn");
    }

    #[test]
    fn khoa_lien_ket() {
        let k = url_key("https://a.example.vn/");
        for same in [
            "https://a.example.vn",
            "https://A.Example.VN/",
            "https://a.example.vn:443",
        ] {
            assert_eq!(url_key(same), k, "{same}");
        }
        for other in [
            "https://a.example.vn/x",
            "https://a.example.vn:8443/",
            "https://b.example.vn/",
            "https://a.example.vn/?q=1",
        ] {
            assert_ne!(url_key(other), k, "{other}");
        }
        assert_eq!(url_key("https://a.vn?q=1"), url_key("https://a.vn/?q=1"));
        assert_ne!(url_key("https://a.vn/X"), url_key("https://a.vn/x"));
    }
}
