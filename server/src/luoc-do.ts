// Lược đồ SQLite trong Durable Object của một đơn vị (dong-bo.md mục 1). Mỗi phần tử của LUOC_DO là MỘT bước nâng, áp đúng một lần, trong
// giao dịch, theo thứ tự; chỉ THÊM bước mới ở cuối - không sửa bước đã phát hành (bản sao lưu ghi số bước để khôi phục đúng lược đồ).
// Mảng (phối hợp, chia sẻ, phụ trách) lưu JSON. Không có trường độ mật (ADR-0022 mục 2.7).

const TRANG_THAI_VB = "('moi', 'dang_xu_ly', 'hoan_thanh', 'huy')";

const V1: readonly string[] = [
  `CREATE TABLE bo_dem (ten TEXT PRIMARY KEY, gia_tri INTEGER NOT NULL)`,
  `INSERT INTO bo_dem (ten, gia_tri) VALUES ('seq', 0)`,
  `CREATE TABLE don_vi (id TEXT PRIMARY KEY, ten TEXT NOT NULL, cau_hinh_nhac TEXT NOT NULL, version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE TABLE bo_phan (id TEXT PRIMARY KEY, ten TEXT NOT NULL, thu_tu INTEGER NOT NULL DEFAULT 0,
     da_xoa INTEGER NOT NULL DEFAULT 0 CHECK (da_xoa IN (0, 1)), version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE TABLE tai_khoan (id TEXT PRIMARY KEY, ho_ten TEXT NOT NULL, chuc_vu TEXT NOT NULL DEFAULT '', bo_phan TEXT,
     vai_tro TEXT NOT NULL CHECK (vai_tro IN ('quan_tri', 'lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc')),
     phu_trach TEXT NOT NULL DEFAULT '[]', trang_thai TEXT NOT NULL CHECK (trang_thai IN ('hoat_dong', 'khoa')),
     version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE TABLE thiet_bi (id TEXT PRIMARY KEY, tai_khoan TEXT NOT NULL, ten TEXT NOT NULL,
     nen_tang TEXT NOT NULL CHECK (nen_tang IN ('windows', 'android')), khoa_cong_khai TEXT NOT NULL, danh_thuc TEXT,
     trang_thai TEXT NOT NULL CHECK (trang_thai IN ('hoat_dong', 'thu_hoi')), tao_luc INTEGER NOT NULL,
     version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE INDEX thiet_bi_tai_khoan ON thiet_bi (tai_khoan)`,
  `CREATE TABLE van_ban (id TEXT PRIMARY KEY,
     chieu TEXT NOT NULL CHECK (chieu IN ('den', 'di')), so_ky_hieu TEXT NOT NULL DEFAULT '', ngay_ban_hanh TEXT, ngay_den TEXT,
     co_quan_ban_hanh TEXT NOT NULL DEFAULT '', trich_yeu TEXT NOT NULL, do_khan INTEGER NOT NULL DEFAULT 0 CHECK (do_khan IN (0, 1, 2)),
     ghi_chu_so TEXT NOT NULL DEFAULT '',
     bo_phan_chu_tri TEXT, nguoi_chu_tri TEXT, bo_phan_phoi_hop TEXT NOT NULL DEFAULT '[]', nguoi_phoi_hop TEXT NOT NULL DEFAULT '[]',
     lanh_dao_chi_dao TEXT, y_kien_chi_dao TEXT NOT NULL DEFAULT '', han_xu_ly TEXT, ket_qua_du_kien TEXT NOT NULL DEFAULT '',
     chia_se TEXT NOT NULL DEFAULT '[]',
     trang_thai TEXT NOT NULL DEFAULT 'moi' CHECK (trang_thai IN ${TRANG_THAI_VB}),
     tien_do_phan_tram INTEGER NOT NULL DEFAULT 0 CHECK (tien_do_phan_tram BETWEEN 0 AND 100), ghi_chu_tien_do TEXT NOT NULL DEFAULT '',
     ngay_hoan_thanh TEXT, ket_qua TEXT NOT NULL DEFAULT '', xoa_luc INTEGER,
     tao_luc INTEGER NOT NULL, nguoi_tao TEXT NOT NULL, version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE INDEX van_ban_han ON van_ban (han_xu_ly) WHERE xoa_luc IS NULL`,
  `CREATE TABLE gia_han (id TEXT PRIMARY KEY, van_ban TEXT NOT NULL, nguoi_de_nghi TEXT NOT NULL, han_de_nghi TEXT NOT NULL,
     ly_do TEXT NOT NULL DEFAULT '', trang_thai TEXT NOT NULL CHECK (trang_thai IN ('cho', 'dong_y', 'tu_choi')), nguoi_duyet TEXT,
     version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE INDEX gia_han_van_ban ON gia_han (van_ban)`,
  `CREATE TABLE nhac (id TEXT PRIMARY KEY, van_ban TEXT NOT NULL, nguoi_nhan TEXT NOT NULL,
     moc TEXT NOT NULL CHECK (moc IN ('truoc_3', 'truoc_1', 'dung_han', 'qua_han', 'tong_hop')), ngay TEXT NOT NULL,
     da_toi INTEGER, da_xem INTEGER, version INTEGER NOT NULL, seq INTEGER NOT NULL, UNIQUE (van_ban, nguoi_nhan, moc, ngay))`,
  `CREATE TABLE don_doc (id TEXT PRIMARY KEY, van_ban TEXT NOT NULL, nguoi_gui TEXT NOT NULL, nguoi_nhan TEXT NOT NULL,
     loi_nhan TEXT NOT NULL DEFAULT '' CHECK (length(loi_nhan) <= 500), gui_luc INTEGER NOT NULL, toi_luc INTEGER, xem_luc INTEGER,
     phan_hoi TEXT CHECK (phan_hoi IS NULL OR length(phan_hoi) <= 500), phan_hoi_luc INTEGER, version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE INDEX don_doc_van_ban ON don_doc (van_ban, nguoi_nhan)`,
  `CREATE TABLE tep (id TEXT PRIMARY KEY, van_ban TEXT NOT NULL, ten TEXT NOT NULL, mime TEXT NOT NULL, co INTEGER NOT NULL,
     sha256 TEXT NOT NULL, nguoi_tai_len TEXT NOT NULL, tai_len_luc INTEGER NOT NULL, da_xoa INTEGER NOT NULL DEFAULT 0 CHECK (da_xoa IN (0, 1)),
     version INTEGER NOT NULL, seq INTEGER NOT NULL)`,
  `CREATE INDEX tep_van_ban ON tep (van_ban)`,
  // Nhật ký đồng bộ. `truong`: JSON các trường lệnh đã đổi - để trộn theo trường khi `base_version` cũ (dong-bo.md mục 3).
  `CREATE TABLE thay_doi (seq INTEGER PRIMARY KEY, loai_ban_ghi TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
     luc INTEGER NOT NULL, nguoi TEXT NOT NULL, lenh TEXT NOT NULL, truong TEXT NOT NULL)`,
  `CREATE INDEX thay_doi_ban_ghi ON thay_doi (loai_ban_ghi, id, version)`,
  // Nhật ký kiểm toán chỉ thêm, nối chuỗi băm (`bam_chuoi` = SHA-256 của chuỗi trước + dòng này). Trigger chặn sửa, chặn xoá dòng trẻ hơn
  // 12 tháng (ADR-0022 mục 2.9) - kể cả lỗi lập trình trong chính Worker này.
  `CREATE TABLE nhat_ky (seq INTEGER PRIMARY KEY, luc INTEGER NOT NULL, nguoi TEXT NOT NULL, thiet_bi TEXT, hanh_dong TEXT NOT NULL,
     doi_tuong TEXT NOT NULL, ket_qua TEXT NOT NULL, bam_truoc TEXT, bam_sau TEXT, bam_chuoi TEXT NOT NULL)`,
  `CREATE TRIGGER nhat_ky_khong_sua BEFORE UPDATE ON nhat_ky BEGIN SELECT RAISE(ABORT, 'nhat_ky chi them'); END`,
  `CREATE TRIGGER nhat_ky_giu_12_thang BEFORE DELETE ON nhat_ky
     WHEN OLD.luc > (CAST(strftime('%s', 'now') AS INTEGER) - 31622400) * 1000
     BEGIN SELECT RAISE(ABORT, 'nhat_ky giu 12 thang'); END`,
  // Idempotency: (thiết bị, khoá lệnh) ⇒ kết quả lần áp đầu, giữ 7 ngày.
  `CREATE TABLE lenh_da_ap (thiet_bi TEXT NOT NULL, khoa TEXT NOT NULL, ket_qua TEXT NOT NULL, luc INTEGER NOT NULL,
     PRIMARY KEY (thiet_bi, khoa)) WITHOUT ROWID`,
  `CREATE INDEX lenh_da_ap_luc ON lenh_da_ap (luc)`,
];

// V2 (TT1, rà độc lập): `INSERT OR REPLACE` không kích hoạt trigger DELETE ⇒ bắt buộc dòng nhật ký mới có seq liền sau dòng cuối.
const V2: readonly string[] = [
  `CREATE TRIGGER nhat_ky_seq_lien_tiep BEFORE INSERT ON nhat_ky
     WHEN NEW.seq IS NOT (SELECT coalesce(max(seq), 0) + 1 FROM nhat_ky)
     BEGIN SELECT RAISE(ABORT, 'nhat_ky seq phai lien tiep'); END`,
];

// V3 (TT2): mã kích hoạt (chỉ băm), lần đăng nhập cuối của thiết bị, neo đầu chuỗi kiểm toán để xoá được dòng > 12 tháng mà chuỗi vẫn
// kiểm được và bản sao lưu sau khi xoá vẫn nạp được (trigger seq liền sau tính từ neo khi bảng rỗng).
const V3: readonly string[] = [
  `CREATE TABLE ma_kich_hoat (bam TEXT PRIMARY KEY, tai_khoan TEXT NOT NULL, het_han INTEGER NOT NULL, so_sai INTEGER NOT NULL DEFAULT 0,
     tao_luc INTEGER NOT NULL, tao_boi TEXT NOT NULL, dung_luc INTEGER, huy_luc INTEGER)`,
  `CREATE INDEX ma_kich_hoat_tai_khoan ON ma_kich_hoat (tai_khoan)`,
  `ALTER TABLE thiet_bi ADD COLUMN dang_nhap_luc INTEGER`,
  // Một dòng: seq + bam_chuoi của dòng nhật ký CUỐI đã xoá (0, '' khi chưa xoá dòng nào).
  `CREATE TABLE neo_kiem_toan (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, bam_chuoi TEXT NOT NULL, luc INTEGER NOT NULL)`,
  `INSERT INTO neo_kiem_toan (id, seq, bam_chuoi, luc) VALUES (1, 0, '', 0)`,
  `DROP TRIGGER nhat_ky_seq_lien_tiep`,
  `CREATE TRIGGER nhat_ky_seq_lien_tiep BEFORE INSERT ON nhat_ky
     WHEN NEW.seq IS NOT (SELECT coalesce((SELECT max(seq) FROM nhat_ky), (SELECT seq FROM neo_kiem_toan WHERE id = 1), 0) + 1)
     BEGIN SELECT RAISE(ABORT, 'nhat_ky seq phai lien tiep'); END`,
  // Neo chỉ tiến (không lùi, không đổi băm của neo cũ trừ khi tiến).
  `CREATE TRIGGER neo_kiem_toan_chi_tien BEFORE UPDATE ON neo_kiem_toan WHEN NEW.seq <= OLD.seq
     BEGIN SELECT RAISE(ABORT, 'neo chi tien'); END`,
];

// V4 (TT3): đồng bộ. `thay_doi.pham_vi` = phần quyết định quyền xem của văn bản SAU lần đổi (JSON `VanBanQuyen` + `xoa`) - để biết người
// kéo đã từng được thấy bản ghi chưa (sự kiện `thu_hoi` chỉ tới người từng thấy, dong-bo.md mục 4); dòng cũ không có (NULL ⇒ coi như đã thấy).
// `tai_khoan.quyen_seq` = seq lần cuối vai trò/bộ phận/phụ trách đổi ⇒ con trỏ cũ hơn phải tải lại (`410`). `diem_nen` = seq lớn nhất đã nén
// khỏi `thay_doi` (con trỏ nhỏ hơn ⇒ `410`).
const V4: readonly string[] = [
  `ALTER TABLE thay_doi ADD COLUMN pham_vi TEXT`,
  `ALTER TABLE tai_khoan ADD COLUMN quyen_seq INTEGER NOT NULL DEFAULT 0`,
  `INSERT INTO bo_dem (ten, gia_tri) VALUES ('diem_nen', 0)`,
];

// V5 (TT3, rà độc lập PR #144): điền `pham_vi` cho dòng văn bản ghi trước V4 từ trạng thái HIỆN TẠI - trước V4 chỉ có `tao_van_ban` và
// `sua_thong_tin_so`, không lệnh nào đổi trường quyền hay `xoa_luc` sau khi tạo ⇒ chính xác (production chạy V4 + V5 cùng lần). Hết dòng NULL ⇒
// không còn gửi thừa `thu_hoi` (lộ id + nhịp) cho người chưa từng thấy.
const V5: readonly string[] = [
  `UPDATE thay_doi SET pham_vi = (SELECT json_object(
       'bo_phan_chu_tri', v.bo_phan_chu_tri, 'bo_phan_phoi_hop', json(v.bo_phan_phoi_hop), 'nguoi_chu_tri', v.nguoi_chu_tri,
       'nguoi_phoi_hop', json(v.nguoi_phoi_hop), 'chia_se', json(v.chia_se), 'lanh_dao_chi_dao', v.lanh_dao_chi_dao,
       'xoa', json(CASE WHEN v.xoa_luc IS NULL THEN 'false' ELSE 'true' END))
     FROM van_ban v WHERE v.id = thay_doi.id)
   WHERE loai_ban_ghi = 'van_ban' AND pham_vi IS NULL`,
];

// V6 (TT6): tệp đính kèm. `khoa_du_lieu`: DEK đơn vị đã bọc (khoa-du-lieu.ts) - nằm trong bản sao lưu, vô dụng nếu thiếu KEK. `tep.khoa_r2`: đối
// tượng R2 của lần tải lên đã chốt (NULL ⇒ đã dọn khỏi R2). `tep_cho`: chỗ giữ của lần tải lên đang chạy (`bo` = 1: đã bỏ, dòng còn lại để dọn R2 lần nữa; `co` = 0: đã
// xoá đối tượng), KHÔNG vào bản sao lưu.
const V6: readonly string[] = [
  `CREATE TABLE khoa_du_lieu (id INTEGER PRIMARY KEY CHECK (id = 1), kek INTEGER NOT NULL, boc TEXT NOT NULL, tao_luc INTEGER NOT NULL)`,
  `ALTER TABLE tep ADD COLUMN khoa_r2 TEXT`,
  `ALTER TABLE tep ADD COLUMN xoa_luc INTEGER`,
  `ALTER TABLE tep ADD COLUMN nguoi_xoa TEXT`,
  `CREATE TABLE tep_cho (khoa_r2 TEXT PRIMARY KEY, id TEXT NOT NULL, tai_khoan TEXT NOT NULL, thiet_bi TEXT NOT NULL, van_ban TEXT NOT NULL,
     co INTEGER NOT NULL, sha256 TEXT NOT NULL, luc INTEGER NOT NULL, bo INTEGER NOT NULL DEFAULT 0 CHECK (bo IN (0, 1)))`,
];

// V7 (TT8, W2): nơi giữ khoá riêng của thiết bị theo LỜI KHAI của máy lúc kích hoạt (1 = TPM/StrongBox/TEE, 0 = phần mềm, NULL = máy không khai).
// Chỉ để quản trị biết, không dùng làm điều kiện cấp quyền: máy chủ chưa kiểm được lời khai.
const V7: readonly string[] = [`ALTER TABLE thiet_bi ADD COLUMN khoa_phan_cung INTEGER CHECK (khoa_phan_cung IN (0, 1))`];

// V8 (VB1, ADR-0023): ai bỏ văn bản vào thùng rác; chỉ mục cho danh sách thùng rác, lượt tự dọn và trần xoá hẳn mỗi ngày.
const V8: readonly string[] = [
  `ALTER TABLE van_ban ADD COLUMN nguoi_xoa TEXT`,
  `CREATE INDEX van_ban_thung_rac ON van_ban (xoa_luc) WHERE xoa_luc IS NOT NULL`,
  `CREATE INDEX thay_doi_xoa_han ON thay_doi (nguoi, luc) WHERE lenh = 'xoa_han_van_ban' AND loai_ban_ghi = 'van_ban'`,
];

// V9 (VB2, ADR-0024): lịch sử sửa từng văn bản. `doi`: JSON {trường: [cũ, mới]}. Khác `thay_doi` (nén sau 30 ngày, không có giá trị) và `nhat_ky` (chỉ băm,
// không xoá được): bảng này có nội dung nên bị xoá cùng văn bản. WITHOUT ROWID: một lần sửa chỉ ghi thêm một dòng.
const V9: readonly string[] = [
  `CREATE TABLE lich_su (van_ban TEXT NOT NULL, version INTEGER NOT NULL, luc INTEGER NOT NULL, nguoi TEXT NOT NULL, lenh TEXT NOT NULL,
     doi TEXT NOT NULL, PRIMARY KEY (van_ban, version)) WITHOUT ROWID`,
];

// V10 (KP0, ADR-0026): bỏ hai chỉ mục mà mỗi lệnh phải trả thêm một dòng ghi. Cả hai chỉ phục vụ việc chạy mỗi ngày một lần (nhắc hạn, dọn khoá lệnh cũ),
// quét cả bảng lúc đó rẻ hơn nhiều: hạn mức đọc gấp 50 lần hạn mức ghi.
const V10: readonly string[] = [`DROP INDEX van_ban_han`, `DROP INDEX lenh_da_ap_luc`];

// V11 (TT8, docs/DATA_MAP.md): lúc xoá tài khoản. Dòng còn lại vì văn bản, đôn đốc, nhật ký trỏ tới mã tài khoản, nhưng không còn họ tên.
const V11: readonly string[] = [`ALTER TABLE tai_khoan ADD COLUMN xoa_luc INTEGER`];

export const LUOC_DO: readonly (readonly string[])[] = [V1, V2, V3, V4, V5, V6, V7, V8, V9, V10, V11];

// Bảng nằm trong bản sao lưu, kèm thứ tự xuất ổn định (khoá chính) để băm dữ liệu trùng khớp sau khôi phục.
export const BANG_SAO_LUU: readonly (readonly [string, string])[] = [
  ['bo_dem', 'ten'],
  ['don_vi', 'id'],
  ['bo_phan', 'id'],
  ['tai_khoan', 'id'],
  ['thiet_bi', 'id'],
  ['van_ban', 'id'],
  ['gia_han', 'id'],
  ['nhac', 'id'],
  ['don_doc', 'id'],
  ['tep', 'id'],
  ['khoa_du_lieu', 'id'],
  ['thay_doi', 'seq'],
  ['lich_su', 'van_ban, version'],
  // Neo nạp TRƯỚC nhật ký (trigger seq liền sau đọc neo khi nhật ký rỗng).
  ['neo_kiem_toan', 'id'],
  ['nhat_ky', 'seq'],
  ['lenh_da_ap', 'thiet_bi, khoa'],
];

export function phienBanLuocDo(sql: SqlStorage): number {
  sql.exec('CREATE TABLE IF NOT EXISTS _luoc_do (phien_ban INTEGER NOT NULL)');
  const r = sql.exec<{ phien_ban: number }>('SELECT phien_ban FROM _luoc_do').toArray();
  if (r.length === 0) {
    sql.exec('INSERT INTO _luoc_do (phien_ban) VALUES (0)');
    return 0;
  }
  return r[0]?.phien_ban ?? 0;
}

// Đưa DO RỖNG về đúng lược đồ `phienBan` để nạp bản sao lưu cũ; sau khi nạp, `apLuocDo` nâng dữ liệu lên bản hiện hành bằng chính các bước đã
// chạy trên DO thật. Người gọi phải kiểm DO rỗng trước và gọi trong `transactionSync`.
export function dungLaiLuocDo(sql: SqlStorage, phienBan: number): void {
  // Bảng `_*` (siêu dữ liệu của bản DO, bảng nội bộ của nền tảng) và `sqlite_*` giữ nguyên.
  const bang = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray();
  for (const { name } of bang) if (/^[a-z][a-z_]*$/.test(name) && !name.startsWith('sqlite_')) sql.exec(`DROP TABLE ${name}`);
  sql.exec('UPDATE _luoc_do SET phien_ban = 0');
  apLuocDo(sql, phienBan);
}

// Siêu dữ liệu riêng của bản DO (vd. tên DO để biết mình còn được định tuyến không). KHÔNG nằm trong bản sao lưu.
export function taoMeta(sql: SqlStorage): void {
  sql.exec('CREATE TABLE IF NOT EXISTS _meta (khoa TEXT PRIMARY KEY, gia_tri TEXT NOT NULL)');
}

// Gọi trong `transactionSync`: lỗi giữa chừng ⇒ không bước nào được ghi.
export function apLuocDo(sql: SqlStorage, den = LUOC_DO.length): number {
  taoMeta(sql);
  const hien = phienBanLuocDo(sql);
  for (let i = hien; i < den; i++) {
    for (const cau of LUOC_DO[i] ?? []) sql.exec(cau);
    sql.exec('UPDATE _luoc_do SET phien_ban = ?', i + 1);
  }
  return Math.max(hien, den);
}
