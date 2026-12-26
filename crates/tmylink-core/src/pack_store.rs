//! Cài gói cấu hình đơn vị vào kho (ADR-0005 mục 3-5): hạn hiệu lực, ghim khoá theo gói, chống nhảy lùi phiên bản,
//! áp nội dung thành bản ghi Đơn vị/Nhóm/Hệ thống có mã tất định trong MỘT giao dịch.

use std::collections::HashSet;

use rusqlite::{OptionalExtension, params};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::error::{Error, Result};
use crate::model::{Content, Entity, Group, System, Unit};
use crate::pack::{PackError, Payload, VerifiedPack};
use crate::store::{Action, Store, audit, meta_set, to_values, upsert};

/// Dung sai đồng hồ khi kiểm `issued_ms` ở tương lai (máy phát hành nhanh giờ).
pub const CLOCK_SKEW_MS: i64 = 24 * 3600 * 1000;

/// Kết quả kiểm một gói với trạng thái thiết bị (chưa ghi gì).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PackCheck {
    /// Chưa cài gói này: cần người dùng đối chiếu vân tay rồi xác nhận (ghim khoá lần đầu).
    New {
        /// Vân tay khoá ký - hiển thị để đối chiếu với văn bản/công văn của đơn vị.
        fingerprint: String,
    },
    /// Bản mới hơn, ký bằng khoá đã ghim.
    Update {
        /// Số thứ tự đang cài.
        installed_serial: u64,
    },
    /// Đúng bản đang cài (cùng số thứ tự, cùng nội dung) - không cần làm gì.
    Unchanged,
}

/// Gói đã cài trên thiết bị.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledPack {
    /// Mã gói.
    pub pack_id: String,
    /// Đơn vị phát hành.
    pub publisher: String,
    /// Khoá được phép ký bản kế (base64url).
    pub signers: Vec<String>,
    /// Số thứ tự đang cài.
    pub serial: u64,
    /// SHA-256 payload.
    pub digest: String,
    /// Phát hành lúc.
    pub issued_ms: i64,
    /// Hết hạn lúc - giao diện nhắc khi đã qua (mục vẫn giữ, chỉ không nhận bản cũ hơn).
    pub expires_ms: i64,
    /// Cài/cập nhật lần cuối lúc.
    pub installed_ms: i64,
    /// (v2) Địa chỉ trong mạng nội bộ gói xin quyền kiểm.
    pub private_targets: Vec<String>,
    /// Người dùng đã xác nhận quyền `private_targets` (thu hồi được bằng [`Store::set_pack_private_ok`]).
    pub private_ok: bool,
}

/// Lựa chọn của người dùng ở màn đối chiếu gói (ADR-0007 mục 2 điều 3, mục 3 điểm 4). Mặc định: không chọn gì.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PackChoice {
    /// Khoá (`PackSystem::key`) các hệ thống người dùng chọn bật giám sát. Gói chỉ GỢI Ý (`PackSystem::monitor`); hệ thống
    /// không có trong danh sách nhận `monitor = false` khi mới tạo. Hệ thống đã có giữ cờ của người dùng.
    pub monitor: Vec<String>,
    /// Người dùng đánh dấu ô "cho phép kiểm N địa chỉ trong mạng nội bộ". Bỏ qua nếu gói không khai `private_targets`.
    pub allow_private: bool,
}

/// Số bản ghi thay đổi khi cài/cập nhật gói.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PackReport {
    /// Bản ghi mới tạo (hoặc hiện lại sau khi gỡ gói).
    pub created: usize,
    /// Bản ghi đổi nội dung.
    pub updated: usize,
    /// Bản ghi gói bỏ khỏi danh sách (đã xoá - bia mộ).
    pub removed: usize,
    /// Bản ghi giữ nguyên (không đổi, hoặc người dùng đã ẩn).
    pub unchanged: usize,
}

/// Mã bản ghi tất định của một mục trong gói: UUIDv8 từ SHA-256(`tmypack/v1/id` · gói · loại · khoá). Hai thiết bị cài
/// cùng gói tạo cùng mã, nên đồng bộ không sinh bản trùng.
#[must_use]
pub fn record_id(pack_id: &str, kind: &str, key: &str) -> String {
    let mut h = Sha256::new();
    for part in [
        b"tmypack/v1/id".as_slice(),
        pack_id.as_bytes(),
        kind.as_bytes(),
        key.as_bytes(),
    ] {
        h.update((part.len() as u64).to_be_bytes());
        h.update(part);
    }
    let d = h.finalize();
    let mut b = [0u8; 16];
    b.copy_from_slice(&d[..16]);
    uuid::Builder::from_custom_bytes(b).into_uuid().to_string()
}

struct Write {
    entity: Entity,
    id: String,
    values: Option<Vec<rusqlite::types::Value>>,
    action: Action,
}

impl Store {
    /// Kiểm gói với trạng thái thiết bị: hạn hiệu lực, khoá đã ghim, số thứ tự. Không ghi gì.
    pub fn check_pack(&self, pack: &VerifiedPack) -> Result<PackCheck> {
        let p = pack.payload();
        let now = self.now_ms();
        if p.issued_ms > now.saturating_add(CLOCK_SKEW_MS) {
            return Err(PackError::NotYetValid.into());
        }
        if p.expires_ms <= now {
            return Err(PackError::Expired.into());
        }
        let Some(row) = self.installed_pack(&p.pack_id)? else {
            return Ok(PackCheck::New {
                fingerprint: pack.fingerprint().to_string(),
            });
        };
        if !row.signers.contains(&pack.signer()) {
            return Err(PackError::UntrustedKey.into());
        }
        match p.serial.cmp(&row.serial) {
            std::cmp::Ordering::Less => Err(PackError::Rollback {
                installed: row.serial,
                offered: p.serial,
            }
            .into()),
            std::cmp::Ordering::Equal if row.digest == pack.digest() => Ok(PackCheck::Unchanged),
            std::cmp::Ordering::Equal => Err(PackError::Equivocation.into()),
            std::cmp::Ordering::Greater => Ok(PackCheck::Update {
                installed_serial: row.serial,
            }),
        }
    }

    /// Cài hoặc cập nhật gói. Lần cài đầu BẮT BUỘC `confirm_fingerprint` khớp vân tay khoá ký (người dùng đã đối
    /// chiếu); cập nhật bỏ qua tham số này. Mục người dùng đã ẩn (xoá) không hiện lại khi cập nhật; `pinned`, `monitor`
    /// và ghi chú đơn vị của người dùng được giữ.
    ///
    /// Như [`Store::install_pack_with`] với lựa chọn mặc định (không bật giám sát mục nào, không cấp địa chỉ riêng).
    pub fn install_pack(
        &mut self,
        pack: &VerifiedPack,
        confirm_fingerprint: Option<&str>,
    ) -> Result<PackReport> {
        self.install_pack_with(pack, confirm_fingerprint, &PackChoice::default())
    }

    /// Cài hoặc cập nhật gói theo lựa chọn của người dùng ở màn đối chiếu. Quyền địa chỉ riêng: lần cài đầu theo
    /// `choice.allow_private`; khi cập nhật giữ xác nhận cũ chỉ nếu danh sách mới nằm trong danh sách đã xác nhận, gói xin
    /// thêm hoặc đổi danh sách khoá ký thì cần người dùng xác nhận lại (`allow_private`).
    pub fn install_pack_with(
        &mut self,
        pack: &VerifiedPack,
        confirm_fingerprint: Option<&str>,
        choice: &PackChoice,
    ) -> Result<PackReport> {
        let check = self.check_pack(pack)?;
        let first = match check {
            PackCheck::Unchanged => return Ok(PackReport::default()),
            PackCheck::New { .. } => {
                if !confirm_fingerprint.is_some_and(|f| pack.fingerprint().matches(f)) {
                    return Err(PackError::FingerprintMismatch.into());
                }
                true
            }
            PackCheck::Update { .. } => false,
        };
        let p = pack.payload();
        let previous: Vec<String> = self.installed_pack_items(&p.pack_id)?.unwrap_or_default();
        let mut report = PackReport::default();
        let mut monitored = Vec::new();
        for s in p.systems.iter().filter(|s| choice.monitor.contains(&s.key)) {
            if !self.exists(Entity::System, &record_id(&p.pack_id, "system", &s.key))? {
                monitored.push(s.url.as_str());
            }
        }
        let mut writes = Vec::new();
        let ids = self.plan_pack(p, first, &choice.monitor, &mut writes, &mut report)?;
        let private_ok = !p.private_targets.is_empty()
            && (choice.allow_private
                || self.installed_pack(&p.pack_id)?.is_some_and(|old| {
                    // Xoay khoá (đổi danh sách khoá ký) cũng bỏ quyền tới khi người dùng xác nhận lại (ADR-0007 mục 3 điểm 3).
                    old.private_ok
                        && old.signers == p.signers
                        && p.private_targets.iter().all(|t| old.private_targets.contains(t))
                }));
        let private_targets = serde_json::to_string(&p.private_targets)?;
        let keep: HashSet<&str> = ids.iter().map(String::as_str).collect();
        for id in previous.iter().filter(|id| !keep.contains(id.as_str())) {
            for entity in [Entity::System, Entity::Group, Entity::Unit] {
                if self.exists(entity, id)? {
                    writes.push(Write {
                        entity,
                        id: id.clone(),
                        values: None,
                        action: Action::Delete,
                    });
                    report.removed += 1;
                }
            }
        }
        let now = self.now_ms();
        let signers = serde_json::to_string(&p.signers)?;
        let items = serde_json::to_string(&ids)?;
        let tx = self.conn.transaction()?;
        let mut last = None;
        for w in &writes {
            let ts = self.hlc.tick();
            upsert(
                &tx,
                w.entity,
                &w.id,
                &ts.to_string(),
                w.values.as_deref(),
                now,
                now,
            )?;
            audit(&tx, &ts, w.entity, &w.id, w.action, now)?;
            last = Some(ts);
        }
        if let Some(ts) = last {
            meta_set(&tx, "hlc", &ts.to_string())?;
        }
        tx.execute(
            "INSERT INTO packs (pack_id, publisher, signers, serial, digest, issued_ms, expires_ms, installed_ms, items,
                                private_targets, private_ok)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(pack_id) DO UPDATE SET publisher = excluded.publisher, signers = excluded.signers,
               serial = excluded.serial, digest = excluded.digest, issued_ms = excluded.issued_ms,
               expires_ms = excluded.expires_ms, installed_ms = excluded.installed_ms, items = excluded.items,
               private_targets = excluded.private_targets, private_ok = excluded.private_ok",
            params![
                p.pack_id,
                p.publisher,
                signers,
                i64::try_from(p.serial).map_err(|_| PackError::Invalid("serial"))?,
                pack.digest(),
                p.issued_ms,
                p.expires_ms,
                now,
                items,
                private_targets,
                i64::from(private_ok)
            ],
        )?;
        tx.commit()?;
        for url in monitored {
            self.confirm_monitor(url)?;
        }
        Ok(report)
    }

    /// Gỡ gói: xoá (bia mộ) mọi mục gói quản lý và bỏ ghim khoá. Trả về số bản ghi đã xoá.
    pub fn remove_pack(&mut self, pack_id: &str) -> Result<usize> {
        let items = self
            .installed_pack_items(pack_id)?
            .ok_or(Error::Pack(PackError::NotInstalled))?;
        self.keep_pins_of(pack_id)?;
        self.keep_mine_of(pack_id)?;
        let mut targets = Vec::new();
        for id in &items {
            for entity in [Entity::System, Entity::Group, Entity::Unit] {
                if self.exists(entity, id)? {
                    targets.push((entity, id.as_str()));
                }
            }
        }
        let now = self.now_ms();
        let tx = self.conn.transaction()?;
        let mut last = None;
        for (entity, id) in &targets {
            let ts = self.hlc.tick();
            upsert(&tx, *entity, id, &ts.to_string(), None, now, now)?;
            audit(&tx, &ts, *entity, id, Action::Delete, now)?;
            last = Some(ts);
        }
        if let Some(ts) = last {
            meta_set(&tx, "hlc", &ts.to_string())?;
        }
        tx.execute("DELETE FROM packs WHERE pack_id = ?1", [pack_id])?;
        tx.commit()?;
        Ok(targets.len())
    }

    /// Bật/thu hồi quyền kiểm địa chỉ trong mạng nội bộ của một gói đã cài (gói không khai `private_targets` thì luôn tắt).
    pub fn set_pack_private_ok(&mut self, pack_id: &str, ok: bool) -> Result<()> {
        let n = self.conn.execute(
            "UPDATE packs SET private_ok = ?2 * (private_targets <> '[]') WHERE pack_id = ?1",
            params![pack_id, i64::from(ok)],
        )?;
        if n == 0 {
            return Err(PackError::NotInstalled.into());
        }
        Ok(())
    }

    /// Các gói đã cài, theo mã gói.
    pub fn installed_packs(&self) -> Result<Vec<InstalledPack>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT pack_id, publisher, signers, serial, digest, issued_ms, expires_ms, installed_ms,
                    private_targets, private_ok
             FROM packs ORDER BY pack_id",
        )?;
        stmt.query_map([], |r| Ok(read_installed(r)))?
            .map(|x| x?)
            .collect()
    }

    /// Một gói đã cài.
    pub fn installed_pack(&self, pack_id: &str) -> Result<Option<InstalledPack>> {
        self.conn
            .query_row(
                "SELECT pack_id, publisher, signers, serial, digest, issued_ms, expires_ms, installed_ms,
                        private_targets, private_ok
                 FROM packs WHERE pack_id = ?1",
                [pack_id],
                |r| Ok(read_installed(r)),
            )
            .optional()?
            .transpose()
    }

    fn installed_pack_items(&self, pack_id: &str) -> Result<Option<Vec<String>>> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT items FROM packs WHERE pack_id = ?1", [pack_id], |r| {
                r.get(0)
            })
            .optional()?;
        raw.map(|s| serde_json::from_str(&s).map_err(Error::from))
            .transpose()
    }

    /// Lập danh sách ghi cho nội dung gói; trả về mã mọi bản ghi gói quản lý (theo thứ tự đơn vị, nhóm, hệ thống).
    fn plan_pack(
        &self,
        p: &Payload,
        first: bool,
        monitor: &[String],
        writes: &mut Vec<Write>,
        report: &mut PackReport,
    ) -> Result<Vec<String>> {
        let unit_id = record_id(&p.pack_id, "unit", "");
        let old_unit = self.get::<Unit>(&unit_id)?;
        let unit = Unit {
            name: p.unit.name.clone(),
            code: p.unit.code.clone(),
            province: p.unit.province.clone(),
            note: old_unit.as_ref().map(|u| u.data.note.clone()).unwrap_or_default(),
        };
        self.plan_one(&unit_id, &unit, old_unit.map(|s| s.data), first, writes, report)?;
        let mut ids = vec![unit_id.clone()];
        for (i, g) in p.groups.iter().enumerate() {
            let id = record_id(&p.pack_id, "group", &g.key);
            let old = self.get::<Group>(&id)?;
            let data = Group {
                unit_id: Some(unit_id.clone()),
                name: g.name.clone(),
                icon: g.icon.clone(),
                sort_order: i64::try_from(i).unwrap_or(i64::MAX),
            };
            self.plan_one(&id, &data, old.map(|s| s.data), first, writes, report)?;
            ids.push(id);
        }
        for (i, s) in p.systems.iter().enumerate() {
            let id = record_id(&p.pack_id, "system", &s.key);
            let old = self.get::<System>(&id)?.map(|s| s.data);
            let data = System {
                group_id: s.group.as_ref().map(|g| record_id(&p.pack_id, "group", g)),
                name: s.name.clone(),
                url: s.url.clone(),
                description: s.description.clone(),
                sso: s.sso,
                pack_id: Some(p.pack_id.clone()),
                sort_order: i64::try_from(i).unwrap_or(i64::MAX),
                pinned: old.as_ref().is_some_and(|o| o.pinned),
                // Gói chỉ gợi ý: mục mới bật giám sát khi người dùng chọn; mục đã có giữ cờ của người dùng.
                monitor: old
                    .as_ref()
                    .map_or_else(|| monitor.contains(&s.key), |o| o.monitor),
                monitor_hosts: s.monitor_hosts.join(" "),
            };
            self.plan_one(&id, &data, old, first, writes, report)?;
            ids.push(id);
        }
        Ok(ids)
    }

    fn plan_one<T: Content + PartialEq>(
        &self,
        id: &str,
        data: &T,
        old: Option<T>,
        first: bool,
        writes: &mut Vec<Write>,
        report: &mut PackReport,
    ) -> Result<()> {
        data.check()?;
        let action = match old {
            Some(o) if &o == data => {
                report.unchanged += 1;
                return Ok(());
            }
            Some(_) => {
                report.updated += 1;
                Action::Update
            }
            // Bia mộ (người dùng đã ẩn) chỉ hiện lại khi cài mới (sau khi gỡ gói).
            None if !first && self.tombstoned(T::ENTITY, id)? => {
                report.unchanged += 1;
                return Ok(());
            }
            None => {
                report.created += 1;
                Action::Create
            }
        };
        let Value::Object(map) = serde_json::to_value(data)? else {
            return Err(Error::InvalidChange("fields"));
        };
        writes.push(Write {
            entity: T::ENTITY,
            id: id.to_owned(),
            values: Some(to_values(T::ENTITY, &map)?),
            action,
        });
        Ok(())
    }

    fn tombstoned(&self, entity: Entity, id: &str) -> Result<bool> {
        let sql = format!("SELECT 1 FROM {} WHERE id = ?1 AND deleted = 1", entity.table());
        Ok(self.conn.query_row(&sql, [id], |_| Ok(())).optional()?.is_some())
    }
}

fn read_installed(r: &rusqlite::Row<'_>) -> Result<InstalledPack> {
    let signers: String = r.get(2)?;
    let serial: i64 = r.get(3)?;
    Ok(InstalledPack {
        pack_id: r.get(0)?,
        publisher: r.get(1)?,
        signers: serde_json::from_str(&signers)?,
        serial: u64::try_from(serial).map_err(|_| Error::InvalidChange("serial"))?,
        digest: r.get(4)?,
        issued_ms: r.get(5)?,
        expires_ms: r.get(6)?,
        installed_ms: r.get(7)?,
        private_targets: serde_json::from_str(&r.get::<_, String>(8)?)?,
        private_ok: r.get::<_, i64>(9)? != 0,
    })
}

#[cfg(test)]
mod tests {
    use super::record_id;

    #[test]
    fn record_ids_are_stable_uuid_v8() {
        let a = record_id("vn.demo", "system", "vpdt");
        assert_eq!(a, record_id("vn.demo", "system", "vpdt"));
        assert_ne!(a, record_id("vn.demo", "group", "vpdt"));
        // Ghép có độ dài nên "ab"+"c" khác "a"+"bc".
        assert_ne!(record_id("vn.ab", "c", ""), record_id("vn.a", "bc", ""));
        let u = uuid::Uuid::try_parse(&a).unwrap_or_default();
        assert_eq!(u.get_version_num(), 8);
    }
}
