//! Ghi bản phát Danh bạ hệ thống vào kho và ghép với mục của gói cấu hình (ADR-0019 mục 2.4 điểm 5, 7).
#![allow(clippy::unwrap_used)]

mod common;

use common::{Fixture, T0, open};
use tmylink_core::directory::apply::SOURCE;
use tmylink_core::directory::{Directory, Entry, Group as DGroup};
use tmylink_core::monitor::{Probe, ProbeState};
use tmylink_core::pack::{self, PackGroup, PackSystem, PackUnit, Payload, SigningKey};
use tmylink_core::pack_store::{PackChoice, record_id};
use tmylink_core::sync::Change;
use tmylink_core::{Entity, Stored, System};

const PACK: &str = "vn.demo.xa-mau";
const DAY: i64 = 24 * 3600 * 1000;

fn group(khoa: &str, thu_tu: u32) -> DGroup {
    DGroup {
        khoa: khoa.into(),
        ten: format!("Nhóm {khoa}"),
        bieu_tuong: "hub".into(),
        thu_tu,
    }
}

fn entry(khoa: &str, nhom: Option<&str>, url: &str, thu_tu: u32) -> Entry {
    Entry {
        khoa: khoa.into(),
        nhom: nhom.map(Into::into),
        ten: format!("Mục {khoa}"),
        mo_ta: String::new(),
        url: url.into(),
        tu_khoa: vec![],
        sso: false,
        thu_tu,
    }
}

fn release(groups: Vec<DGroup>, entries: Vec<Entry>) -> Directory {
    Directory {
        number: 1,
        issued_at: "2026-12-18T00:00:00Z".into(),
        groups,
        entries,
    }
}

fn base() -> Directory {
    release(
        vec![group("b", 2), group("a", 1)],
        vec![
            entry("le", None, "https://le.example.vn/", 1),
            entry("mail", Some("b"), "https://mail.example.vn/", 1),
            entry("motcua", Some("a"), "https://motcua.example.vn/", 1),
        ],
    )
}

fn pack_system(key: &str, url: &str, hosts: &[&str]) -> PackSystem {
    PackSystem {
        key: key.into(),
        group: Some("g".into()),
        name: format!("Gói {key}"),
        url: url.into(),
        description: String::new(),
        sso: false,
        monitor: false,
        monitor_hosts: hosts.iter().map(|h| (*h).into()).collect(),
    }
}

/// Gói có `motcua` trùng bản phát (viết khác) và `noibo` chỉ có trong gói; người dùng bật giám sát cả hai, cho kiểm nội bộ.
fn install(f: &mut Fixture, serial: u64) {
    let k = SigningKey::from_bytes(&[1; 32]);
    let t0 = i64::try_from(T0).unwrap();
    let p = Payload {
        pack_id: PACK.into(),
        serial,
        issued_ms: t0 - DAY,
        expires_ms: t0 + 300 * DAY,
        publisher: "Đơn vị mẫu (dữ liệu giả)".into(),
        signers: vec![pack::public_key_b64(&k)],
        unit: PackUnit {
            name: "Xã Mẫu".into(),
            code: "00000".into(),
            province: "Tỉnh Mẫu".into(),
        },
        groups: vec![PackGroup {
            key: "g".into(),
            name: "Nhóm gói".into(),
            icon: String::new(),
        }],
        systems: vec![
            pack_system("motcua", "https://MotCua.example.vn", &["sso.example.vn"]),
            pack_system("noibo", "https://noibo.example.vn/", &[]),
        ],
        private_targets: vec!["10.1.2.0/24".into()],
    };
    let v = pack::read(&pack::sign(&p, &k).unwrap()).unwrap();
    let fp = v.fingerprint().to_string();
    let choice = PackChoice {
        monitor: vec!["motcua".into(), "noibo".into()],
        allow_private: true,
    };
    f.store.install_pack_with(&v, Some(&fp), &choice).unwrap();
}

fn systems(f: &Fixture) -> Vec<Stored<System>> {
    f.store.directory_systems().unwrap()
}

fn names(f: &Fixture) -> Vec<String> {
    systems(f).into_iter().map(|s| s.data.name).collect()
}

fn sid(khoa: &str) -> String {
    record_id(SOURCE, "system", khoa)
}

fn pid(khoa: &str) -> String {
    record_id(PACK, "system", khoa)
}

fn get(f: &Fixture, id: &str) -> System {
    f.store.directory_system(id).unwrap().unwrap().data
}

fn visible(f: &Fixture, id: &str) -> bool {
    f.store.directory_system(id).unwrap().is_some()
}

fn apply(f: &mut Fixture, d: &Directory) -> bool {
    f.store.apply_system_directory(d).unwrap()
}

fn pin(f: &mut Fixture, id: &str, on: bool) {
    assert_eq!(
        f.store.set_system_pinned(id, on).unwrap().map(|s| s.data.pinned),
        Some(on)
    );
}

fn monitor(f: &mut Fixture, id: &str, on: bool) {
    assert_eq!(
        f.store
            .set_system_monitor(id, on)
            .unwrap()
            .map(|s| s.data.monitor),
        Some(on)
    );
}

/// Mọi bản ghi đồng bộ/sao lưu được của kho.
fn all(f: &Fixture) -> Vec<Change> {
    Entity::ALL
        .iter()
        .flat_map(|e| f.store.all_changes(*e).unwrap())
        .collect()
}

/// Đồng bộ hai chiều như TsuLink.
fn sync(a: &mut Fixture, b: &mut Fixture) {
    let (from_a, from_b) = (all(a), all(b));
    b.store.restore(&from_a, &[]).unwrap();
    a.store.restore(&from_b, &[]).unwrap();
}

/// Giờ của cả hai máy.
fn at(a: &Fixture, b: &Fixture, minutes: u64) {
    for f in [a, b] {
        f.clock.set(T0 + minutes * 60_000);
    }
}

fn checked(f: &mut Fixture, id: &str) {
    f.store
        .record_check(&Probe {
            system_id: id.to_owned(),
            checked_ms: i64::try_from(T0).unwrap(),
            state: ProbeState::Up,
            http_status: Some(200),
            latency_ms: 1,
            cert_expires_ms: None,
            error: None,
        })
        .unwrap();
}

#[test]
fn kho_trong_nhan_du_va_khong_dong_bo() {
    let mut f = open();
    assert!(apply(&mut f, &base()));
    // Thứ tự: nhóm a, nhóm b, rồi mục không nhóm.
    assert_eq!(names(&f), ["Mục motcua", "Mục mail", "Mục le"]);
    let groups: Vec<_> = f.store.directory_groups().unwrap();
    assert_eq!(groups[0].data.name, "Nhóm a");
    assert_eq!(groups.len(), 2);
    assert!(
        systems(&f)
            .iter()
            .all(|s| !s.data.monitor && !s.data.pinned && s.data.pack_id.as_deref() == Some(SOURCE))
    );
    assert!(!apply(&mut f, &base()), "áp lại cùng bản không ghi gì");
    assert_eq!(all(&f).len(), 0, "bản phát không vào đồng bộ hay sao lưu");
    assert_eq!(f.store.all_audit().unwrap().len(), 0);
    assert_eq!(
        f.store.installed_packs().unwrap().len(),
        0,
        "không hiện như một gói đã cài"
    );
}

#[test]
fn ghep_muc_goi_trung_lien_ket() {
    let mut f = open();
    install(&mut f, 1);
    pin(&mut f, &pid("motcua"), true);
    checked(&mut f, &pid("motcua"));
    let kept = get(&f, &pid("noibo"));

    assert!(apply(&mut f, &base()));
    assert!(!visible(&f, &pid("motcua")));
    let m = get(&f, &sid("motcua"));
    assert!(m.pinned && m.monitor);
    assert_eq!(m.monitor_hosts, "sso.example.vn");
    assert_eq!(f.store.monitor_history(&sid("motcua"), 0).unwrap().len(), 1);
    assert_eq!(f.store.monitor_history(&pid("motcua"), 0).unwrap().len(), 0);
    assert_eq!(get(&f, &pid("noibo")), kept, "mục riêng không đụng tới");
    assert_eq!(names(&f).len(), 4);

    // Một liên kết chỉ kiểm một lần; quyền nội bộ người dùng đã cho gói còn hiệu lực với đúng liên kết đó.
    f.store.set_monitor_enabled(true).unwrap();
    f.clock.set(T0 + 24 * 3_600_000);
    let due = f.store.monitor_due(0).unwrap();
    let mut ids: Vec<_> = due.iter().map(|t| t.system_id.clone()).collect();
    ids.sort();
    let mut want = vec![sid("motcua"), pid("noibo")];
    want.sort();
    assert_eq!(ids, want);
    assert!(due.iter().all(|t| t.private == ["10.1.2.0/24"]));
    assert_eq!(
        f.store.monitor_target(&sid("mail")).unwrap().private.len(),
        0,
        "mục không trùng gói không có quyền nội bộ"
    );
    f.store.set_pack_private_ok(PACK, false).unwrap();
    assert_eq!(
        f.store.monitor_target(&sid("motcua")).unwrap().private.len(),
        0,
        "thu hồi quyền của gói có hiệu lực ngay"
    );
}

#[test]
fn cap_nhat_go_va_cai_lai_goi_sau_khi_ghep() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    install(&mut f, 2);
    assert!(
        !visible(&f, &pid("motcua")),
        "cập nhật gói không làm mục đã ghép hiện lại"
    );
    f.store.remove_pack(PACK).unwrap();
    assert_eq!(names(&f), ["Mục motcua", "Mục mail", "Mục le"]);
    assert!(
        !get(&f, &sid("motcua")).monitor,
        "gỡ gói thì giám sát thừa hưởng cũng thôi"
    );
    install(&mut f, 2);
    apply(&mut f, &base());
    assert!(!visible(&f, &pid("motcua")));
    assert_eq!(names(&f).len(), 4);
}

#[test]
fn ban_phat_bo_muc_thi_muc_goi_hien_lai_dung_lua_chon() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    monitor(&mut f, &sid("motcua"), false);
    let mut d = base();
    d.entries.retain(|e| e.khoa != "motcua");
    assert!(apply(&mut f, &d));
    assert!(!visible(&f, &sid("motcua")));
    assert!(
        !get(&f, &pid("motcua")).monitor,
        "không tự bật lại giám sát người dùng đã tắt"
    );
}

#[test]
fn lien_ket_doi_thi_tat_giam_sat() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    let id = sid("motcua");
    pin(&mut f, &id, true);

    let mut d = base();
    d.entries[2].ten = "Một cửa".into();
    apply(&mut f, &d);
    let s = get(&f, &id);
    assert_eq!(s.name, "Một cửa");
    assert!(s.pinned && s.monitor);

    d.entries[2].url = "https://motcua2.example.vn/".into();
    apply(&mut f, &d);
    let s = get(&f, &id);
    assert_eq!(s.url, "https://motcua2.example.vn/");
    assert!(s.pinned && !s.monitor);
    assert_eq!(s.monitor_hosts, "");
    assert_eq!(
        f.store.monitor_target(&id).unwrap().private.len(),
        0,
        "quyền nội bộ không theo sang liên kết mới"
    );
    assert!(
        !visible(&f, &pid("motcua")),
        "liên kết cũ trong gói không thành mục thứ hai"
    );
}

#[test]
fn muc_va_nhom_bi_bo_khoi_ban_phat() {
    let mut f = open();
    apply(&mut f, &base());
    let d = release(
        vec![group("a", 1)],
        vec![entry("motcua", Some("a"), "https://motcua.example.vn/", 1)],
    );
    apply(&mut f, &d);
    assert_eq!(names(&f), ["Mục motcua"]);
    assert_eq!(f.store.directory_groups().unwrap().len(), 1);
    assert_eq!(f.store.search_systems("mail", 10).unwrap().len(), 0);
    apply(&mut f, &base());
    assert_eq!(names(&f).len(), 3);
}

#[test]
fn tim_kiem_ca_tu_khoa_va_ghim_len_dau() {
    let mut f = open();
    install(&mut f, 1);
    let mut d = base();
    d.entries[1].tu_khoa = vec!["hộp thư công vụ".into()];
    apply(&mut f, &d);
    let hit = |f: &Fixture, q: &str| -> Vec<String> {
        let r = f.store.search_systems(q, 10).unwrap();
        r.into_iter().map(|s| s.id).collect()
    };
    assert_eq!(hit(&f, "hop thu"), [sid("mail")]);
    assert_eq!(hit(&f, "motcua"), [sid("motcua")], "mục gói ẩn không ra kết quả");
    assert_eq!(hit(&f, "noibo"), [pid("noibo")]);
    pin(&mut f, &sid("le"), true);
    assert_eq!(hit(&f, "muc")[0], sid("le"));
    assert_eq!(hit(&f, "")[0], sid("le"));
}

#[test]
fn noi_dung_dai_toi_da_va_lien_ket_chua_nfc() {
    let mut f = open();
    let mut g = group(&"g".repeat(64), 1);
    g.ten = "ữ".repeat(200);
    g.bieu_tuong = "x".repeat(100);
    let mut e = entry(&"e".repeat(64), Some(&g.khoa), "https://a.example.vn/e\u{301}", 1);
    e.ten = "ữ".repeat(200);
    e.mo_ta = "ữ".repeat(4000);
    let id = sid(&e.khoa);
    let d = release(vec![g], vec![e]);
    apply(&mut f, &d);
    monitor(&mut f, &id, true);
    assert!(!apply(&mut f, &d));
    assert!(get(&f, &id).monitor);
}

// ---------- Nhiều máy, sao lưu ----------

#[test]
fn khoi_phuc_vao_may_moi_giu_lua_chon() {
    let (mut old, mut new) = (open(), open());
    apply(&mut old, &base());
    pin(&mut old, &sid("mail"), true);
    monitor(&mut old, &sid("mail"), true);
    // Máy mới mở app sau: ghép bản phát trước khi người dùng kịp khôi phục.
    at(&old, &new, 60);
    apply(&mut new, &base());
    new.store
        .restore(&all(&old), &old.store.all_audit().unwrap())
        .unwrap();
    let s = get(&new, &sid("mail"));
    assert!(s.pinned && s.monitor);
}

#[test]
fn hai_may_ap_ban_phat_khong_de_lua_chon() {
    let (mut a, mut b) = (open(), open());
    apply(&mut a, &base());
    apply(&mut b, &base());
    monitor(&mut a, &sid("mail"), true);
    sync(&mut a, &mut b);
    assert!(get(&b, &sid("mail")).monitor);

    at(&a, &b, 1);
    monitor(&mut a, &sid("mail"), false);
    pin(&mut a, &sid("mail"), true);
    // B chưa đồng bộ, nhận bản phát mới đẩy thứ tự mọi mục.
    at(&a, &b, 2);
    let mut d = base();
    d.entries
        .push(entry("moi", Some("a"), "https://moi.example.vn/", 0));
    apply(&mut b, &d);
    sync(&mut a, &mut b);
    for f in [&a, &b] {
        let s = get(f, &sid("mail"));
        assert!(s.pinned && !s.monitor);
    }
    // Hai máy giữ hai bản khác nhau: mỗi máy theo bản của mình.
    assert_eq!((names(&a).len(), names(&b).len()), (3, 4));
}

#[test]
fn hai_may_lech_ban_thi_giam_sat_theo_dung_lien_ket_da_bat() {
    let (mut a, mut b) = (open(), open());
    let mut d = base();
    d.entries[1].url = "https://mail2.example.vn/".into();
    apply(&mut a, &d);
    apply(&mut b, &base());
    monitor(&mut b, &sid("mail"), true);
    sync(&mut a, &mut b);
    assert!(get(&b, &sid("mail")).monitor);
    assert!(
        !get(&a, &sid("mail")).monitor,
        "liên kết ở A chưa ai cho phép giám sát"
    );
    assert_eq!(get(&a, &sid("mail")).url, "https://mail2.example.vn/");
}

#[test]
fn may_ghep_goi_sau_khong_bat_lai_thu_da_tat() {
    let (mut a, mut b) = (open(), open());
    install(&mut a, 1);
    install(&mut b, 1);
    at(&a, &b, 1);
    apply(&mut a, &base());
    monitor(&mut a, &sid("motcua"), false);
    at(&a, &b, 2);
    apply(&mut b, &base());
    assert!(get(&b, &sid("motcua")).monitor);
    sync(&mut a, &mut b);
    apply(&mut a, &base());
    apply(&mut b, &base());
    for f in [&a, &b] {
        assert!(!get(f, &sid("motcua")).monitor);
        assert_eq!(names(f).len(), 4);
    }
}

#[test]
fn bat_giam_sat_lien_ket_moi_khong_thanh_dong_y_cho_lien_ket_cu() {
    for drop_entry in [false, true] {
        let mut f = open();
        install(&mut f, 1);
        apply(&mut f, &base());
        monitor(&mut f, &sid("motcua"), false);
        let mut d = base();
        d.entries[2].url = "https://motcua2.example.vn/".into();
        apply(&mut f, &d);
        monitor(&mut f, &sid("motcua"), true);
        // Bản phát trả lại liên kết cũ, hoặc bỏ mục làm mục gói hiện lại: liên kết cũ chưa được đồng ý.
        let mut d = base();
        let id = if drop_entry {
            d.entries.pop();
            pid("motcua")
        } else {
            sid("motcua")
        };
        apply(&mut f, &d);
        let s = get(&f, &id);
        assert!(s.url.to_lowercase().starts_with("https://motcua.example.vn"));
        assert!(!s.monitor);
    }
}

#[test]
fn muc_goi_bi_ghi_sau_khong_thang_lan_tat_truoc() {
    let (mut a, mut b) = (open(), open());
    install(&mut a, 1);
    install(&mut b, 1);
    apply(&mut a, &base());
    at(&a, &b, 1);
    monitor(&mut a, &sid("motcua"), false);
    // B chưa có bản phát: chỉ ghim và cập nhật gói, dòng gói (giám sát bật) mới hơn lần tắt ở A.
    at(&a, &b, 2);
    pin(&mut b, &pid("motcua"), true);
    install(&mut b, 2);
    apply(&mut b, &base());
    sync(&mut a, &mut b);
    apply(&mut a, &base());
    apply(&mut b, &base());
    for f in [&a, &b] {
        let s = get(f, &sid("motcua"));
        assert!(s.pinned && !s.monitor);
    }
}

#[test]
fn tat_giam_sat_o_may_lech_ban_phat_toi_may_kia() {
    let (mut a, mut b) = (open(), open());
    install(&mut a, 1);
    install(&mut b, 1);
    // A có bản phát: giám sát bật qua ô tích lúc cài + lựa chọn tường minh. B chưa có bản phát: thấy mục gói.
    apply(&mut a, &base());
    monitor(&mut a, &sid("motcua"), true);
    sync(&mut a, &mut b);
    at(&a, &b, 5);
    monitor(&mut b, &pid("motcua"), false);
    sync(&mut a, &mut b);
    apply(&mut a, &base());
    assert!(
        !get(&a, &sid("motcua")).monitor,
        "lệnh tắt ở máy lệch bản phát phải tới"
    );
    // Bật lại ở A thì có hiệu lực, dù mục gói ẩn bị ghi lại vì việc khác (ghim).
    at(&a, &b, 10);
    monitor(&mut a, &sid("motcua"), true);
    pin(&mut a, &sid("motcua"), true);
    assert!(get(&a, &sid("motcua")).monitor);
}

#[test]
fn cai_lai_goi_va_danh_dau_giam_sat_thi_co_hieu_luc() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    pin(&mut f, &sid("motcua"), true);
    monitor(&mut f, &sid("motcua"), false);
    f.store.remove_pack(PACK).unwrap();
    assert!(get(&f, &sid("motcua")).pinned);
    install(&mut f, 1);
    apply(&mut f, &base());
    assert!(get(&f, &sid("motcua")).monitor);
}

#[test]
fn go_goi_giu_ghim_thua_huong() {
    let mut f = open();
    install(&mut f, 1);
    pin(&mut f, &pid("motcua"), true);
    apply(&mut f, &base());
    f.store.remove_pack(PACK).unwrap();
    assert!(get(&f, &sid("motcua")).pinned);
}

#[test]
fn hai_muc_ban_phat_cung_lien_ket_giu_cho_da_ghep() {
    let mut f = open();
    install(&mut f, 1);
    let mut d = base();
    d.entries
        .push(entry("doi", Some("a"), "https://motcua.example.vn/", 2));
    apply(&mut f, &d);
    d.entries[3].thu_tu = 0;
    apply(&mut f, &d);
    assert!(get(&f, &sid("motcua")).monitor);
    assert!(!get(&f, &sid("doi")).monitor);
}

/// Bản phát gốc với liên kết của `motcua` đổi thành `url`.
fn moved_to(url: &str) -> Directory {
    let mut d = base();
    d.entries[2].url = url.into();
    d
}

fn moved(f: &Fixture) -> Option<String> {
    f.store.moved_systems().unwrap().remove(&sid("motcua"))
}

#[test]
fn doi_ten_mien_co_dau_bao_toi_khi_nguoi_dung_xac_nhan() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    assert!(
        f.store.moved_systems().unwrap().is_empty(),
        "mục mới nhận không báo"
    );
    // Cùng tên miền, khác đường dẫn: không báo.
    apply(&mut f, &moved_to("https://motcua.example.vn/moi"));
    assert_eq!(moved(&f), None);
    // Đổi hai lần liên tiếp: vẫn so với tên miền người dùng thấy lần cuối.
    apply(&mut f, &moved_to("https://b.example.vn/"));
    apply(&mut f, &moved_to("https://c.example.vn/"));
    assert_eq!(moved(&f).as_deref(), Some("motcua.example.vn"));
    // Xác nhận đúng liên kết đã nhìn thấy; bản phát vừa đổi thì không nhận.
    let id = sid("motcua");
    assert!(!f.store.acknowledge_system(&id, "https://b.example.vn/").unwrap());
    assert!(moved(&f).is_some());
    assert!(f.store.acknowledge_system(&id, "https://c.example.vn/").unwrap());
    assert_eq!(moved(&f), None);
    assert!(
        !f.store
            .acknowledge_system(&pid("noibo"), "https://noibo.example.vn/")
            .unwrap()
    );
}

#[test]
fn doi_ten_mien_roi_quay_lai_hoac_bo_muc_roi_them_lai() {
    let mut f = open();
    apply(&mut f, &base());
    apply(&mut f, &moved_to("https://b.example.vn/"));
    apply(&mut f, &base());
    assert_eq!(moved(&f), None, "về tên miền cũ thì thôi báo");
    apply(&mut f, &release(vec![], vec![]));
    apply(&mut f, &moved_to("https://b.example.vn/"));
    assert_eq!(moved(&f).as_deref(), Some("motcua.example.vn"));
}

#[test]
fn ten_don_vi_lay_tu_cai_dat_truoc_goi() {
    let mut f = open();
    assert_eq!(f.store.unit_name().unwrap(), "");
    install(&mut f, 1);
    assert_eq!(f.store.unit_name().unwrap(), "Xã Mẫu");
    f.store.set_unit_name("  UBND \n phường  Mẫu ").unwrap();
    assert_eq!(f.store.unit_name().unwrap(), "UBND phường Mẫu");
    f.store.set_unit_name("").unwrap();
    assert_eq!(
        f.store.unit_name().unwrap(),
        "",
        "để trống là lựa chọn, không quay về gói"
    );
    // Chữ tổ hợp (dán từ PDF) đếm sau khi gộp dấu.
    assert!(f.store.set_unit_name(&"a\u{323}\u{302}".repeat(200)).is_ok());
    assert!(f.store.set_unit_name(&"x".repeat(201)).is_err());
    assert!(f.store.set_unit_name("a\u{7}b").is_err());
}

fn mine(f: &Fixture) -> Vec<String> {
    f.store.my_systems().unwrap()
}

fn choose(f: &mut Fixture, add: &[String], remove: &[String]) -> usize {
    f.store.change_my_systems(add, remove).unwrap()
}

#[test]
fn he_thong_cua_toi_theo_thu_tu_danh_ba_va_bo_ma_la() {
    let mut f = open();
    install(&mut f, 1);
    apply(&mut f, &base());
    assert_eq!(mine(&f).len(), 0);
    let picked = [pid("noibo"), sid("mail"), sid("motcua")];
    assert_eq!(choose(&mut f, &picked, &[]), 3);
    assert_eq!(choose(&mut f, &["khong-co".to_owned()], &[]), 0);
    let want: Vec<_> = systems(&f)
        .into_iter()
        .map(|s| s.id)
        .filter(|id| picked.contains(id))
        .collect();
    assert_eq!(mine(&f), want);
    // Chọn lại thứ đã chọn thì không ghi thêm bản ghi nào.
    let before = f.store.all_audit().unwrap().len();
    assert_eq!(choose(&mut f, &picked, &[]), 0);
    assert_eq!(f.store.all_audit().unwrap().len(), before);
    assert_eq!(choose(&mut f, &[], &[sid("mail")]), 1);
    assert!(!mine(&f).contains(&sid("mail")));
}

#[test]
fn he_thong_cua_toi_di_theo_muc_khi_ghep_va_go_goi() {
    let mut f = open();
    install(&mut f, 1);
    choose(&mut f, &[pid("motcua")], &[]);
    apply(&mut f, &base());
    assert_eq!(
        mine(&f),
        [sid("motcua")],
        "mục gói đã chọn bị ẩn thì mục bản phát thay chỗ"
    );
    let mut d = base();
    d.entries.retain(|e| e.khoa != "motcua");
    apply(&mut f, &d);
    assert_eq!(
        mine(&f),
        [pid("motcua")],
        "bản phát bỏ mục thì mục gói hiện lại, vẫn là của tôi"
    );
    apply(&mut f, &base());
    f.store.remove_pack(PACK).unwrap();
    assert_eq!(mine(&f), [sid("motcua")], "gỡ gói không làm mất lựa chọn");

    let mut f = open();
    install(&mut f, 1);
    choose(&mut f, &[pid("motcua")], &[]);
    apply(&mut f, &base());
    choose(&mut f, &[], &[sid("motcua")]);
    assert_eq!(mine(&f).len(), 0, "bỏ chọn thắng lựa chọn cũ của mục gói đang ẩn");
    apply(&mut f, &d);
    assert_eq!(mine(&f).len(), 0);
}

#[test]
fn hai_may_cung_chon_thi_giu_ca_hai_va_cung_thu_tu() {
    let (mut a, mut b) = (open(), open());
    for f in [&mut a, &mut b] {
        apply(f, &base());
    }
    choose(&mut a, &[sid("mail")], &[]);
    choose(&mut b, &[sid("le")], &[]);
    sync(&mut a, &mut b);
    assert_eq!(mine(&a), [sid("mail"), sid("le")]);
    assert_eq!(mine(&a), mine(&b));
    assert_eq!(names(&a), names(&b));
    at(&a, &b, 1);
    choose(&mut b, &[], &[sid("mail")]);
    sync(&mut a, &mut b);
    assert_eq!(mine(&a), [sid("le")]);
}
