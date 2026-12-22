#![no_main]
use libfuzzer_sys::fuzz_target;
use tmylink_sync::thong_diep as td;

// Bộ đọc thông điệp đồng bộ từ máy chủ (TT3, THREAT_MODEL T55): không hoảng loạn trên mọi đầu vào; thứ đã nhận phải đúng
// bất biến (mã định danh UUIDv7, số trong miền an toàn, version > 0) - bản đệm dựa vào các bất biến này.
fuzz_target!(|data: &[u8]| {
    let id_dung = |s: &str| td::la_uuid_v7(s);
    let so_dung = |n: i64| (0..=td::SO_AN_TOAN).contains(&n);
    let kiem_ban_ghi = |b: &td::BanGhi| {
        assert!(id_dung(&b.id) && b.version > 0 && so_dung(b.version) && so_dung(b.seq));
    };
    let kiem_phan_tu = |p: &td::PhanTu| match p {
        td::PhanTu::BanGhi(b) => kiem_ban_ghi(b),
        td::PhanTu::ThuHoi { id, seq, .. } | td::PhanTu::Xoa { id, seq, .. } => assert!(id_dung(id) && so_dung(*seq)),
    };
    if let Ok(t) = td::doc_trang_thay_doi(data) {
        assert!(so_dung(t.den));
        t.thay_doi.iter().for_each(kiem_phan_tu);
    }
    if let Ok(a) = td::doc_trang_anh_chup(data) {
        a.ban_ghi.iter().for_each(kiem_ban_ghi);
        if let Some(c) = &a.trang_tiep {
            assert!(td::la_b64u(c, 200));
        }
    }
    if let Ok(k) = td::doc_ket_qua_lenh(data) {
        for r in &k {
            assert!(id_dung(&r.khoa));
            assert_eq!(r.ket_qua == td::LoaiKetQua::TuChoi, r.ma_loi.is_some());
            if let Some(b) = &r.ban_ghi {
                kiem_ban_ghi(b);
            }
        }
    }
    let _ = td::doc_loi(data);
    let _ = td::doc_phien(data);
    let _ = td::doc_thach_thuc(data);
    let _ = td::doc_kich_hoat(data);
    if let Ok(tho) = tmylink_sync::ky::chu_ky_tho(data) {
        assert_eq!(tho.len(), 64);
    }
    if let Ok(s) = std::str::from_utf8(data)
        && let Ok(td::ThongDiepWs::ThayDoi(t)) = td::doc_ws(s)
    {
        t.thay_doi.iter().for_each(kiem_phan_tu);
    }
});
