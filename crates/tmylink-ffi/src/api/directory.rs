//! Danh bạ hệ thống + gói cấu hình đơn vị: bọc [`tmylink_core::Store`] cho Dart.
//!
//! `Store` giữ `rusqlite::Connection` (Send nhưng không Sync) ⇒ bọc trong `Mutex`: flutter_rust_bridge chạy hàm trên
//! nhóm luồng, mỗi lúc chỉ một luồng chạm kết nối. Khoá CSDL đi qua cầu dưới dạng byte và bị xoá khỏi bộ nhớ ngay
//! sau khi mở kho - Dart không giữ khoá lâu hơn một lần gọi (ADR-0006 mục 3).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use flutter_rust_bridge::frb;
use tmylink_core::pack::{self, VerifiedPack};
use tmylink_core::pack_store::{InstalledPack, PackCheck, PackChoice};
use tmylink_core::{DbKey, Group, KeyProvider, Store, Stored, System};
use zeroize::Zeroizing;

use super::error::{ApiError, ApiResult};

/// Trần kết quả bảng lệnh `Ctrl+K`.
pub const MAX_SEARCH: u32 = 50;

/// Nhóm hệ thống (DTO).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupDto {
    /// Id.
    pub id: String,
    /// Tên nhóm.
    pub name: String,
    /// Tên biểu tượng (bộ biểu tượng của app; lạ ⇒ biểu tượng mặc định).
    pub icon: String,
    /// Thứ tự hiển thị.
    pub sort_order: i64,
    /// Đơn vị sở hữu (nếu có).
    pub unit_id: Option<String>,
}

/// Hệ thống trong danh bạ (DTO).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemDto {
    /// Id.
    pub id: String,
    /// Nhóm.
    pub group_id: Option<String>,
    /// Tên hiển thị.
    pub name: String,
    /// Địa chỉ `https://` (lõi đã kiểm).
    pub url: String,
    /// Mô tả.
    pub description: String,
    /// Đăng nhập qua SSO tỉnh.
    pub sso: bool,
    /// Gói cấu hình quản lý mục này (`None` = người dùng tự thêm).
    pub pack_id: Option<String>,
    /// Thứ tự hiển thị.
    pub sort_order: i64,
    /// Đã ghim.
    pub pinned: bool,
    /// Người dùng bật giám sát truy cập cho hệ thống này (chỉ chạy khi công tắc tổng bật).
    pub monitor: bool,
    /// Tên miền người dùng đã thấy trước khi bản phát đổi liên kết sang tên miền khác (`None` = không đổi): giao diện phải báo và hỏi trước khi mở.
    pub moved_from: Option<String>,
}

/// Khoảng tô sáng tính theo **đơn vị mã UTF-16** của chuỗi Dart (`String.substring` dùng được ngay).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Highlight {
    /// Vị trí bắt đầu (UTF-16).
    pub start: u32,
    /// Vị trí kết thúc, không gồm (UTF-16).
    pub end: u32,
}

/// Một kết quả của bảng lệnh.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchHit {
    /// Hệ thống.
    pub system: SystemDto,
    /// Khoảng tô sáng trong tên.
    pub name_highlights: Vec<Highlight>,
    /// Khoảng tô sáng trong mô tả.
    pub description_highlights: Vec<Highlight>,
}

/// Trạng thái gói so với thiết bị.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackStatus {
    /// Chưa cài - người dùng phải đối chiếu vân tay khoá ký trước khi cài.
    First,
    /// Bản mới hơn, ký bằng khoá đã ghim.
    Update,
    /// Đúng bản đang cài.
    Unchanged,
}

/// Một hệ thống trong gói (xem trước khi cài - người dùng thấy địa chỉ trước khi tin).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackSystemPreview {
    /// Khoá trong gói (dùng cho lựa chọn giám sát khi cài).
    pub key: String,
    /// Tên.
    pub name: String,
    /// Địa chỉ.
    pub url: String,
    /// Gói GỢI Ý giám sát hệ thống này (ô chọn vẫn mặc định không chọn - ADR-0007 mục 2 điều 3).
    pub monitor_suggested: bool,
}

/// Xem trước một gói đã kiểm chữ ký (chưa ghi gì vào kho).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackPreview {
    /// Mã gói.
    pub pack_id: String,
    /// Đơn vị phát hành.
    pub publisher: String,
    /// Tên đơn vị trong gói.
    pub unit_name: String,
    /// Tỉnh/thành.
    pub province: String,
    /// Số thứ tự phát hành.
    pub serial: i64,
    /// Thời điểm phát hành (ms Unix).
    pub issued_ms: i64,
    /// Hết hạn (ms Unix).
    pub expires_ms: i64,
    /// Số nhóm.
    pub group_count: u32,
    /// Hệ thống trong gói.
    pub systems: Vec<PackSystemPreview>,
    /// Vân tay khoá ký `XXXX-XXXX-...` (8 nhóm hex).
    pub fingerprint: String,
    /// Trạng thái so với thiết bị.
    pub status: PackStatus,
    /// Số thứ tự đang cài (khi `Update`).
    pub installed_serial: Option<i64>,
    /// (v2) Địa chỉ trong mạng nội bộ gói xin quyền kiểm (máy chủ hoặc dải <= /24, /64). Rỗng = không xin.
    pub private_targets: Vec<String>,
}

/// Kết quả cài gói.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PackReportDto {
    /// Bản ghi mới.
    pub created: u32,
    /// Bản ghi cập nhật.
    pub updated: u32,
    /// Bản ghi gỡ (không còn trong gói).
    pub removed: u32,
    /// Không đổi.
    pub unchanged: u32,
}

/// Gói đã cài (DTO).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledPackDto {
    /// Mã gói.
    pub pack_id: String,
    /// Đơn vị phát hành.
    pub publisher: String,
    /// Số thứ tự.
    pub serial: i64,
    /// Hết hạn (ms Unix).
    pub expires_ms: i64,
    /// Lúc cài (ms Unix).
    pub installed_ms: i64,
    /// Vân tay các khoá ký đang ghim.
    pub signer_fingerprints: Vec<String>,
    /// (v2) Địa chỉ mạng nội bộ gói xin quyền kiểm.
    pub private_targets: Vec<String>,
    /// Người dùng đã xác nhận quyền kiểm địa chỉ nội bộ.
    pub private_ok: bool,
}

/// Khoá dùng một lần cho [`Store::open`]: giữ bản sao đã xoá-khi-huỷ.
struct OnceKey(DbKey);

impl KeyProvider for OnceKey {
    fn load_or_create(&self) -> tmylink_core::Result<DbKey> {
        Ok(self.0.clone())
    }
}

fn key_from(bytes: Vec<u8>) -> ApiResult<DbKey> {
    let bytes = Zeroizing::new(bytes);
    let arr: [u8; 32] = bytes
        .as_slice()
        .try_into()
        .map_err(|_| ApiError::new("db.bad_key_length", "khoá CSDL phải 32 byte"))?;
    let key = DbKey::from_bytes(arr);
    // `arr` là bản sao trên ngăn xếp - xoá ngay.
    let mut arr = arr;
    zeroize::Zeroize::zeroize(&mut arr);
    Ok(key)
}

/// Khoá một lần từ byte Dart gửi (cũng dùng cho bản đệm chế độ Đơn vị).
pub(crate) fn once_key(bytes: Vec<u8>) -> ApiResult<impl KeyProvider> {
    Ok(OnceKey(key_from(bytes)?))
}

/// Sinh khoá CSDL 256 bit mới. Dart cất vào kho bí mật của thiết bị (Keystore / DPAPI / Keychain / libsecret)
/// TRƯỚC khi tạo kho, rồi đọc lại từ kho đó để mở.
pub fn generate_db_key() -> ApiResult<Vec<u8>> {
    let k = DbKey::generate()?;
    Ok(k.as_bytes().to_vec())
}

/// Đã có tệp kho ở đường dẫn này chưa.
#[frb(sync)]
#[must_use]
pub fn store_exists(path: String) -> bool {
    PathBuf::from(path).is_file()
}

fn utf16_ranges(text: &str, ranges: &[std::ops::Range<usize>]) -> Vec<Highlight> {
    let at = |byte: usize| -> u32 {
        let n = text.get(..byte).map_or(0, |s| s.encode_utf16().count());
        u32::try_from(n).unwrap_or(u32::MAX)
    };
    ranges
        .iter()
        .map(|r| Highlight {
            start: at(r.start),
            end: at(r.end),
        })
        .collect()
}

/// Khoảng tô sáng (UTF-16) cho `query` trong `text` - gõ không dấu vẫn tô đúng chữ có dấu.
#[frb(sync)]
#[must_use]
pub fn highlight_ranges(text: String, query: String) -> Vec<Highlight> {
    utf16_ranges(&text, &tmylink_core::text::highlight(&text, &query))
}

pub(crate) fn system_dto(s: Stored<System>, moved: &HashMap<String, String>) -> SystemDto {
    SystemDto {
        moved_from: moved.get(&s.id).cloned(),
        id: s.id,
        group_id: s.data.group_id,
        name: s.data.name,
        url: s.data.url,
        description: s.data.description,
        sso: s.data.sso,
        pack_id: s.data.pack_id,
        sort_order: s.data.sort_order,
        pinned: s.data.pinned,
        monitor: s.data.monitor,
    }
}

/// DTO của bản ghi vừa sửa; `None` ⇒ lỗi không tìm thấy.
pub(crate) fn found(s: Option<Stored<System>>, store: &Store) -> ApiResult<SystemDto> {
    let s = s.ok_or_else(|| ApiError::new("record.not_found", "không tìm thấy hệ thống"))?;
    Ok(system_dto(s, &store.moved_systems()?))
}

fn group_dto(g: Stored<Group>) -> GroupDto {
    GroupDto {
        id: g.id,
        name: g.data.name,
        icon: g.data.icon,
        sort_order: g.data.sort_order,
        unit_id: g.data.unit_id,
    }
}

fn to_u32(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn to_i64(n: u64) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

fn installed_dto(p: InstalledPack) -> InstalledPackDto {
    InstalledPackDto {
        pack_id: p.pack_id,
        publisher: p.publisher,
        serial: to_i64(p.serial),
        expires_ms: p.expires_ms,
        installed_ms: p.installed_ms,
        signer_fingerprints: p
            .signers
            .iter()
            .filter_map(|k| pack::fingerprint_of(k).ok().map(|f| f.to_string()))
            .collect(),
        private_targets: p.private_targets,
        private_ok: p.private_ok,
    }
}

/// Kho của app (mã hoá SQLCipher v4) - đối tượng mờ duy nhất Dart giữ.
#[frb(opaque)]
pub struct DirectoryHandle {
    pub(crate) store: Arc<Mutex<Store>>,
    pub(crate) net: super::monitor::MonitorNet,
    /// Nối tiếp các lượt ghép Danh bạ hệ thống (đọc tệp + ghi kho); luôn lấy TRƯỚC `store`.
    pub(crate) applying: Mutex<()>,
}

impl DirectoryHandle {
    /// Mở kho (tạo mới khi `create` và chưa có tệp). Khoá sai ⇒ `db.wrong_key`.
    pub fn open(path: String, db_key: Vec<u8>, create: bool) -> ApiResult<DirectoryHandle> {
        let key = OnceKey(key_from(db_key)?);
        let store = Store::open(&PathBuf::from(path), &key, create)?;
        Ok(Self {
            store: Arc::new(Mutex::new(store)),
            net: super::monitor::MonitorNet::default(),
            applying: Mutex::default(),
        })
    }

    pub(crate) fn lock(&self) -> ApiResult<MutexGuard<'_, Store>> {
        self.store
            .lock()
            .map_err(|_| ApiError::new("internal.poisoned", "kho bị khoá hỏng sau lỗi trước"))
    }

    /// Phiên bản lược đồ CSDL.
    pub fn schema_version(&self) -> ApiResult<i64> {
        Ok(self.lock()?.schema_version()?)
    }

    /// Mọi nhóm, theo thứ tự hiển thị rồi tên.
    pub fn groups(&self) -> ApiResult<Vec<GroupDto>> {
        Ok(self
            .lock()?
            .directory_groups()?
            .into_iter()
            .map(group_dto)
            .collect())
    }

    /// Mọi hệ thống, theo thứ tự hiển thị rồi tên.
    pub fn systems(&self) -> ApiResult<Vec<SystemDto>> {
        let store = self.lock()?;
        let moved = store.moved_systems()?;
        Ok(store
            .directory_systems()?
            .into_iter()
            .map(|s| system_dto(s, &moved))
            .collect())
    }

    /// Tìm cho bảng lệnh `Ctrl+K`: mục ghim trước, rồi theo độ liên quan; ô trống ⇒ mục ghim + thứ tự.
    pub fn search(&self, query: String, limit: u32) -> ApiResult<Vec<SearchHit>> {
        let store = self.lock()?;
        let hits = store.search_systems(&query, limit.clamp(1, MAX_SEARCH))?;
        let moved = store.moved_systems()?;
        drop(store);
        Ok(hits
            .into_iter()
            .map(|s| {
                let name_highlights =
                    utf16_ranges(&s.data.name, &tmylink_core::text::highlight(&s.data.name, &query));
                let description_highlights = utf16_ranges(
                    &s.data.description,
                    &tmylink_core::text::highlight(&s.data.description, &query),
                );
                SearchHit {
                    system: system_dto(s, &moved),
                    name_highlights,
                    description_highlights,
                }
            })
            .collect())
    }

    /// Ghim / bỏ ghim một hệ thống. Trả về bản ghi sau khi sửa.
    pub fn set_pinned(&self, id: String, pinned: bool) -> ApiResult<SystemDto> {
        let mut store = self.lock()?;
        let s = store.set_system_pinned(&id, pinned)?;
        found(s, &store)
    }

    /// Mã các hệ thống người dùng chọn là của mình (chỉ mục đang có trong danh bạ), theo thứ tự hiển thị.
    pub fn my_systems(&self) -> ApiResult<Vec<String>> {
        Ok(self.lock()?.my_systems()?)
    }

    /// Thêm / bớt hệ thống của tôi (chỉ gửi phần thay đổi). Trả về số mục đổi.
    pub fn change_my_systems(&self, add: Vec<String>, remove: Vec<String>) -> ApiResult<u32> {
        Ok(to_u32(self.lock()?.change_my_systems(&add, &remove)?))
    }

    /// Người dùng đồng ý mở liên kết `url` sau dấu báo đổi tên miền. `false` ⇒ bản phát vừa đổi liên kết khác, phải hỏi lại.
    pub fn acknowledge_domain(&self, id: String, url: String) -> ApiResult<bool> {
        Ok(self.lock()?.acknowledge_system(&id, &url)?)
    }

    /// Tên đơn vị cho bảng theo dõi: đã đặt trong Cài đặt, chưa thì lấy từ gói cấu hình cài gần nhất (rỗng khi không có).
    pub fn unit_name(&self) -> ApiResult<String> {
        Ok(self.lock()?.unit_name()?)
    }

    /// Đặt tên đơn vị (tối đa 200 ký tự, rỗng ⇒ bảng để trống).
    pub fn set_unit_name(&self, name: String) -> ApiResult<()> {
        Ok(self.lock()?.set_unit_name(&name)?)
    }

    /// Kiểm chữ ký + đối chiếu với thiết bị, KHÔNG ghi gì. Gói hỏng/sai chữ ký/hết hạn/nhảy lùi ⇒ lỗi `pack.*`.
    pub fn check_pack(&self, bytes: Vec<u8>) -> ApiResult<PackPreview> {
        let pack = pack::read(&bytes)?;
        let check = self.lock()?.check_pack(&pack)?;
        Ok(preview(&pack, &check))
    }

    /// Cài/cập nhật gói. Lần cài đầu BẮT BUỘC `confirm_fingerprint` khớp vân tay (người dùng đã đối chiếu).
    /// `monitor`: khoá các hệ thống người dùng chọn bật giám sát (chỉ áp cho hệ thống mới tạo); `allow_private`: người
    /// dùng đánh dấu ô cho phép kiểm địa chỉ nội bộ gói xin (ADR-0007 mục 3).
    pub fn install_pack(
        &self,
        bytes: Vec<u8>,
        confirm_fingerprint: Option<String>,
        monitor: Vec<String>,
        allow_private: bool,
    ) -> ApiResult<PackReportDto> {
        let pack = pack::read(&bytes)?;
        let choice = PackChoice {
            monitor,
            allow_private,
        };
        let r = self
            .lock()?
            .install_pack_with(&pack, confirm_fingerprint.as_deref(), &choice)?;
        Ok(PackReportDto {
            created: to_u32(r.created),
            updated: to_u32(r.updated),
            removed: to_u32(r.removed),
            unchanged: to_u32(r.unchanged),
        })
    }

    /// Gói đã cài.
    pub fn installed_packs(&self) -> ApiResult<Vec<InstalledPackDto>> {
        Ok(self
            .lock()?
            .installed_packs()?
            .into_iter()
            .map(installed_dto)
            .collect())
    }

    /// Bật/thu hồi quyền kiểm địa chỉ nội bộ của gói đã cài (gói không khai `private_targets` thì luôn tắt).
    pub fn set_pack_private_ok(&self, pack_id: String, ok: bool) -> ApiResult<()> {
        Ok(self.lock()?.set_pack_private_ok(&pack_id, ok)?)
    }

    /// Gỡ gói (xoá mọi mục gói quản lý, bỏ ghim khoá). Trả về số bản ghi đã xoá.
    pub fn remove_pack(&self, pack_id: String) -> ApiResult<u32> {
        Ok(to_u32(self.lock()?.remove_pack(&pack_id)?))
    }
}

fn preview(pack: &VerifiedPack, check: &PackCheck) -> PackPreview {
    let p = pack.payload();
    let (status, installed_serial) = match check {
        PackCheck::New { .. } => (PackStatus::First, None),
        PackCheck::Update { installed_serial } => (PackStatus::Update, Some(to_i64(*installed_serial))),
        PackCheck::Unchanged => (PackStatus::Unchanged, Some(to_i64(p.serial))),
    };
    PackPreview {
        pack_id: p.pack_id.clone(),
        publisher: p.publisher.clone(),
        unit_name: p.unit.name.clone(),
        province: p.unit.province.clone(),
        serial: to_i64(p.serial),
        issued_ms: p.issued_ms,
        expires_ms: p.expires_ms,
        group_count: to_u32(p.groups.len()),
        systems: p
            .systems
            .iter()
            .map(|s| PackSystemPreview {
                key: s.key.clone(),
                name: s.name.clone(),
                url: s.url.clone(),
                monitor_suggested: s.monitor,
            })
            .collect(),
        fingerprint: pack.fingerprint().as_str().to_owned(),
        status,
        installed_serial,
        private_targets: p.private_targets.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &[u8] = include_bytes!("../../../../packs/an-giang-nui-cam.tmypack");

    fn open_new(dir: &tempfile::TempDir) -> ApiResult<(DirectoryHandle, Vec<u8>, String)> {
        let path = dir.path().join("tmylink.db").to_string_lossy().into_owned();
        let key = generate_db_key()?;
        assert_eq!(key.len(), 32);
        let h = DirectoryHandle::open(path.clone(), key.clone(), true)?;
        Ok((h, key, path))
    }

    fn code<T>(r: ApiResult<T>) -> String {
        match r {
            Ok(_) => "ok".to_owned(),
            Err(e) => e.code,
        }
    }

    #[test]
    fn cai_goi_mau_can_doi_chieu_van_tay_roi_hien_danh_ba() -> ApiResult<()> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let (h, _, path) = open_new(&dir)?;
        assert!(store_exists(path));
        assert!(h.schema_version()? >= 2);
        assert_eq!(h.systems()?.len(), 0);

        let p = h.check_pack(SAMPLE.to_vec())?;
        assert_eq!(p.status, PackStatus::First);
        assert_eq!(p.installed_serial, None);
        assert_eq!(p.fingerprint.len(), 39);
        assert!(p.systems.iter().all(|s| s.url.starts_with("https://")));
        // Không trang tính, không Zalo (O2).
        assert!(
            p.systems
                .iter()
                .all(|s| !s.url.contains("docs.google.com") && !s.url.contains("zalo"))
        );

        assert_eq!(
            code(h.install_pack(SAMPLE.to_vec(), None, vec![], false)),
            "pack.fingerprint_mismatch"
        );
        assert_eq!(
            code(h.install_pack(SAMPLE.to_vec(), Some("0000-0000".into()), vec![], false)),
            "pack.fingerprint_mismatch"
        );
        let typed = p.fingerprint.to_lowercase().replace('-', " ");
        let r = h.install_pack(SAMPLE.to_vec(), Some(typed), vec![], false)?;
        assert!(r.created as usize >= p.systems.len());
        assert_eq!(h.check_pack(SAMPLE.to_vec())?.status, PackStatus::Unchanged);
        // Cài lại bản y hệt: không đổi gì.
        assert_eq!(
            h.install_pack(SAMPLE.to_vec(), None, vec![], false)?,
            PackReportDto {
                created: 0,
                updated: 0,
                removed: 0,
                unchanged: 0
            }
        );

        let systems = h.systems()?;
        let groups = h.groups()?;
        assert_eq!(systems.len(), p.systems.len());
        assert_eq!(groups.len(), p.group_count as usize);
        assert!(
            systems
                .iter()
                .all(|s| s.pack_id.as_deref() == Some(p.pack_id.as_str()))
        );
        assert!(systems.iter().all(|s| {
            s.group_id
                .as_ref()
                .is_none_or(|g| groups.iter().any(|x| &x.id == g))
        }));
        let sorted = systems
            .windows(2)
            .all(|w| (w[0].sort_order, &w[0].name) <= (w[1].sort_order, &w[1].name));
        assert!(sorted);

        let installed = h.installed_packs()?;
        assert_eq!(installed.len(), 1);
        assert_eq!(installed[0].signer_fingerprints, vec![p.fingerprint.clone()]);
        assert_eq!(installed[0].serial, p.serial);

        assert_eq!(
            h.remove_pack(p.pack_id.clone())? as usize,
            systems.len() + groups.len() + 1
        );
        assert_eq!(h.systems()?.len(), 0);
        assert_eq!(code(h.remove_pack(p.pack_id)), "pack.not_installed");
        Ok(())
    }

    #[test]
    fn doi_ten_mien_va_ten_don_vi_qua_cau() -> ApiResult<()> {
        use tmylink_core::directory::{Directory, Entry};
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let (h, _, _) = open_new(&dir)?;
        let release = |url: &str| Directory {
            number: 1,
            issued_at: "2026-12-20T00:00:00Z".into(),
            groups: vec![],
            entries: vec![Entry {
                khoa: "motcua".into(),
                nhom: None,
                ten: "Một cửa".into(),
                mo_ta: String::new(),
                url: url.into(),
                tu_khoa: vec![],
                sso: false,
                thu_tu: 0,
            }],
        };
        h.lock()?
            .apply_system_directory(&release("https://cu.example.vn/"))?;
        assert_eq!(h.systems()?[0].moved_from, None);
        let url = "https://moi.example.vn/";
        h.lock()?.apply_system_directory(&release(url))?;
        let s = h.systems()?.remove(0);
        assert_eq!(s.moved_from.as_deref(), Some("cu.example.vn"));
        assert_eq!(h.search("mot cua".into(), 5)?[0].system, s);
        assert_eq!(
            h.set_pinned(s.id.clone(), true)?.moved_from.as_deref(),
            Some("cu.example.vn")
        );
        // Chưa xác nhận ⇒ lõi tự từ chối kiểm và bật giám sát, không dựa vào giao diện.
        assert_eq!(code(h.check_now(s.id.clone(), 3000)), "directory.moved");
        assert_eq!(code(h.set_system_monitor(s.id.clone(), true)), "directory.moved");
        assert!(!h.acknowledge_domain(s.id.clone(), "https://khac.example.vn/".into())?);
        assert!(h.acknowledge_domain(s.id.clone(), url.into())?);
        assert!(h.set_system_monitor(s.id, true)?.monitor);
        assert_eq!(h.systems()?[0].moved_from, None);

        assert_eq!(h.unit_name()?, "");
        h.set_unit_name("UBND phường Mẫu".into())?;
        assert_eq!(h.unit_name()?, "UBND phường Mẫu");
        Ok(())
    }

    #[test]
    fn tim_khong_dau_va_ghim_len_dau() -> ApiResult<()> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let (h, _, _) = open_new(&dir)?;
        let fp = h.check_pack(SAMPLE.to_vec())?.fingerprint;
        h.install_pack(SAMPLE.to_vec(), Some(fp), vec![], false)?;
        let all = h.systems()?;
        let target = all.last().ok_or_else(|| ApiError::new("test", "rỗng"))?.clone();

        // Ô trống: theo thứ tự; ghim một mục ⇒ mục đó lên đầu.
        let before = h.search(String::new(), 50)?;
        assert_eq!(before.len(), all.len());
        let pinned = h.set_pinned(target.id.clone(), true)?;
        assert!(pinned.pinned);
        assert_eq!(h.set_pinned(target.id.clone(), true)?, pinned);
        assert_eq!(h.search(String::new(), 50)?[0].system.id, target.id);
        assert!(!h.set_pinned(target.id.clone(), false)?.pinned);
        assert_eq!(code(h.set_pinned("khong-co".into(), true)), "record.not_found");

        // Gõ không dấu phần đầu tên ⇒ tìm thấy, tô sáng đúng vị trí UTF-16 trong tên CÓ dấu.
        let word: String = target
            .name
            .split_whitespace()
            .next()
            .unwrap_or_default()
            .to_owned();
        let folded = tmylink_core::text::fold(&word);
        let hits = h.search(folded.clone(), 0)?;
        assert!(!hits.is_empty() && hits.len() <= 1, "limit 0 kẹp về 1");
        let hits = h.search(folded, 50)?;
        let hit = hits
            .iter()
            .find(|x| x.system.id == target.id)
            .ok_or_else(|| ApiError::new("test", "không thấy"))?;
        let first = hit
            .name_highlights
            .first()
            .ok_or_else(|| ApiError::new("test", "không tô"))?;
        let utf16: Vec<u16> = target.name.encode_utf16().collect();
        let shown = String::from_utf16_lossy(&utf16[first.start as usize..first.end as usize]);
        assert_eq!(tmylink_core::text::fold(&shown), tmylink_core::text::fold(&word));
        assert_eq!(h.search("zzzqqq".into(), 10)?.len(), 0);
        Ok(())
    }

    #[test]
    fn khoa_sai_hoac_sai_do_dai_bi_tu_choi() -> ApiResult<()> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let (h, key, path) = open_new(&dir)?;
        drop(h);
        assert_eq!(
            code(DirectoryHandle::open(path.clone(), vec![7; 32], false)),
            "db.wrong_key"
        );
        assert_eq!(
            code(DirectoryHandle::open(path.clone(), vec![7; 16], false)),
            "db.bad_key_length"
        );
        let missing = dir.path().join("khong-co.db").to_string_lossy().into_owned();
        assert!(!store_exists(missing.clone()));
        assert_eq!(
            code(DirectoryHandle::open(missing, key.clone(), false)),
            "db.missing"
        );
        assert!(DirectoryHandle::open(path, key, false).is_ok());
        Ok(())
    }

    #[test]
    fn goi_hong_bao_ma_on_dinh() -> ApiResult<()> {
        let dir = tempfile::tempdir().map_err(|_| ApiError::new("test", "tempdir"))?;
        let (h, _, _) = open_new(&dir)?;
        assert_eq!(code(h.check_pack(b"khong phai goi".to_vec())), "pack.malformed");
        let mut tampered = SAMPLE.to_vec();
        if let Some(i) = tampered.windows(4).position(|w| w == b"\"pay") {
            // Đổi một ký tự trong payload base64 (sau `"payload":"`).
            let j = i + 12;
            tampered[j] = if tampered[j] == b'A' { b'B' } else { b'A' };
        }
        assert!(code(h.check_pack(tampered)).starts_with("pack."));
        assert_eq!(code(h.check_pack(vec![b' '; 2 * 1024 * 1024])), "pack.too_large");
        Ok(())
    }

    #[test]
    fn to_sang_tinh_theo_utf16() {
        // "𝔸" chiếm 2 đơn vị UTF-16, 4 byte UTF-8.
        let r = highlight_ranges("𝔸 Dịch vụ công".into(), "dich".into());
        assert_eq!(r, vec![Highlight { start: 3, end: 7 }]);
        assert_eq!(highlight_ranges("Một cửa".into(), "   ".into()).len(), 0);
    }
}
