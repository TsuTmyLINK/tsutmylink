//! Bản đệm chế độ Đơn vị: tệp SQLite3MC lược đồ SQLCipher v4 (mở qua `tmylink_core::store::open_encrypted`, cùng chuẩn mã
//! hoá với kho chế độ Trên máy nhưng là tệp + khoá RIÊNG), giữ bản sao đã chiếu theo quyền và hàng đợi lệnh bền.
//!
//! Bất biến:
//! - Mọi lần áp từ máy chủ (trang thay đổi, trang ảnh chụp cuối, kết quả lô lệnh) là MỘT giao dịch: con trỏ và dữ liệu
//!   không bao giờ lệch nhau sau khi app bị tắt giữa chừng.
//! - Bản ghi chỉ được thay bằng `version` LỚN HƠN (thứ tự tới của HTTP/WebSocket/kết quả lệnh không quan trọng).
//! - `thu_hoi`/`xoa` luôn xoá (thừa an toàn hơn sót - dữ liệu người dùng không còn quyền thấy không ở lại máy).
//! - Lệnh rời hàng đợi chỉ khi máy chủ trả `ap`/`trung` (đã áp đúng một lần) hoặc `tu_choi` (chuyển sang `lenh_loi`).

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::{Map, Value};
use tmylink_core::KeyProvider;

use crate::loi::{KetQua, Loi};
use crate::thong_diep::{
    BanGhi, KetQuaLenh, Kieu, Lenh, LoaiKetQua, PhanTu, SO_AN_TOAN, TRAN_DU_LIEU_LENH, TRAN_LO,
    TRAN_THAN_GUI, TrangAnhChup, TrangThayDoi, la_ma, la_uuid_v7, lenh_json, uuid_moi,
};

/// Phiên bản lược đồ bản đệm cao nhất bản này hiểu.
pub const LUOC_DO: i64 = 3;

/// Số ngày giữ nhắc trong bản đệm - như bảo trì hằng ngày của máy chủ (`donNhac`, 60 ngày).
pub const NHAC_GIU_NGAY: u32 = 60;

const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("../migrations/0001_ban_dem.sql")),
    (2, include_str!("../migrations/0002_nhac_don_doc.sql")),
    (3, include_str!("../migrations/0003_tep.sql")),
];

/// Danh tính thiết bị sau kích hoạt (không bí mật: khoá riêng ở kho khoá phần cứng).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DanhTinh {
    /// Mã thiết bị.
    pub thiet_bi: String,
    /// Tài khoản.
    pub tai_khoan: String,
    /// Đơn vị.
    pub don_vi: String,
}

/// Lệnh bị máy chủ từ chối.
#[derive(Debug, Clone, PartialEq)]
pub struct LenhLoi {
    /// Lệnh gốc.
    pub lenh: Lenh,
    /// Mã lỗi (`xung_dot`, `khong_du_quyen`, `khong_tim_thay`, `du_lieu_sai`...).
    pub ma_loi: String,
    /// Lúc bị từ chối (mili-giây Unix).
    pub luc: i64,
}

/// Lệnh người dùng vừa thao tác, chưa có `khoa`.
#[derive(Debug, Clone, PartialEq)]
pub struct LenhMoi {
    /// Loại lệnh (`quyen.json`).
    pub loai: String,
    /// Bản ghi đích.
    pub id: Option<String>,
    /// Phiên bản bản ghi app đang thấy.
    pub base_version: Option<i64>,
    /// Dữ liệu lệnh.
    pub du_lieu: Map<String, Value>,
}

/// Tóm tắt một lần áp.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct TomTat {
    /// Bản ghi thêm/thay.
    pub cap_nhat: usize,
    /// Bản ghi xoá (thu hồi hoặc xoá hẳn).
    pub xoa: usize,
    /// Lệnh rời hàng đợi vì đã áp.
    pub lenh_xong: usize,
    /// Lệnh bị từ chối.
    pub lenh_loi: usize,
    /// Tệp chưa gửi bị bỏ vì người dùng không còn thấy văn bản.
    pub tep_bo: usize,
}

/// Bản đệm đã mở khoá.
#[derive(Debug)]
pub struct BanDem {
    pub(crate) conn: Connection,
    /// Tệp chưa gửi bị bỏ khi thay ảnh chụp, chờ [`Self::lay_tep_bo`].
    tep_bo: usize,
}

pub(crate) fn bay_gio() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn doc_ban_ghi(kieu: &str, id: String, version: i64, seq: i64, du_lieu: &str) -> KetQua<Option<BanGhi>> {
    let Some(kieu) = Kieu::tu_ten(kieu) else {
        return Ok(None);
    };
    let du_lieu: Map<String, Value> =
        serde_json::from_str(du_lieu).map_err(|_| Loi::LenhSai("du_lieu trong bản đệm hỏng"))?;
    Ok(Some(BanGhi {
        kieu,
        id,
        version,
        seq,
        du_lieu,
    }))
}

fn doc_lenh(
    id_khoa: String,
    loai: String,
    id: Option<String>,
    base_version: Option<i64>,
    du_lieu: &str,
) -> KetQua<Lenh> {
    let du_lieu = serde_json::from_str(du_lieu).map_err(|_| Loi::LenhSai("du_lieu trong hàng đợi hỏng"))?;
    Ok(Lenh {
        khoa: id_khoa,
        loai,
        id,
        base_version,
        du_lieu,
    })
}

pub(crate) fn meta_get(c: &Connection, k: &str) -> KetQua<Option<String>> {
    Ok(
        c.query_row("SELECT gia_tri FROM meta WHERE khoa = ?1", [k], |r| r.get(0))
            .optional()?,
    )
}

fn meta_set(c: &Connection, k: &str, v: &str) -> KetQua<()> {
    c.execute("INSERT INTO meta (khoa, gia_tri) VALUES (?1, ?2) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri", [k, v])?;
    Ok(())
}

fn meta_del(c: &Connection, k: &str) -> KetQua<()> {
    c.execute("DELETE FROM meta WHERE khoa = ?1", [k])?;
    Ok(())
}

/// Ghi bản ghi nếu `version` lớn hơn bản đang giữ. Trả `true` nếu đã ghi.
pub(crate) fn ghi_neu_moi_hon(tx: &Transaction<'_>, bang: &str, b: &BanGhi) -> KetQua<bool> {
    let du = Value::Object(b.du_lieu.clone()).to_string();
    let sql = format!(
        "INSERT INTO {bang} (kieu, id, version, seq, du_lieu) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (kieu, id) DO UPDATE SET version = excluded.version, seq = excluded.seq, du_lieu = excluded.du_lieu
         WHERE excluded.version > {bang}.version"
    );
    Ok(tx.execute(&sql, params![b.kieu.ten(), b.id, b.version, b.seq, du])? > 0)
}

impl BanDem {
    /// Mở (hoặc tạo nếu `create`) bản đệm mã hoá tại `path`.
    pub fn mo(path: &Path, keys: &dyn KeyProvider, create: bool) -> KetQua<Self> {
        let conn = tmylink_core::store::open_encrypted(path, keys, create)?;
        let mut s = Self { conn, tep_bo: 0 };
        s.migrate()?;
        Ok(s)
    }

    fn migrate(&mut self) -> KetQua<()> {
        let hien: i64 = self.conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if hien > LUOC_DO {
            return Err(Loi::LuocDoMoiHon);
        }
        for &(v, sql) in MIGRATIONS.iter().filter(|(v, _)| *v > hien) {
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", v)?;
            tx.commit()?;
        }
        Ok(())
    }

    // ------------------------------------------------------------ danh tính + con trỏ

    /// Danh tính thiết bị (sau kích hoạt).
    pub fn danh_tinh(&self) -> KetQua<Option<DanhTinh>> {
        let tb = meta_get(&self.conn, "thiet_bi")?;
        let tk = meta_get(&self.conn, "tai_khoan")?;
        let dv = meta_get(&self.conn, "don_vi")?;
        Ok(match (tb, tk, dv) {
            (Some(thiet_bi), Some(tai_khoan), Some(don_vi)) => Some(DanhTinh {
                thiet_bi,
                tai_khoan,
                don_vi,
            }),
            _ => None,
        })
    }

    /// Ghi danh tính sau kích hoạt. Bản đệm phải trống (một tệp bản đệm cho đúng một thiết bị).
    pub fn dat_danh_tinh(&mut self, d: &DanhTinh) -> KetQua<()> {
        if ![&d.thiet_bi, &d.tai_khoan, &d.don_vi]
            .iter()
            .all(|s| la_uuid_v7(s))
        {
            return Err(Loi::LenhSai("danh tính phải là UUIDv7"));
        }
        if let Some(cu) = self.danh_tinh()?
            && cu != *d
        {
            return Err(Loi::LenhSai(
                "bản đệm đã thuộc thiết bị khác - xoá trước khi kích hoạt lại",
            ));
        }
        let tx = self.conn.transaction()?;
        meta_set(&tx, "thiet_bi", &d.thiet_bi)?;
        meta_set(&tx, "tai_khoan", &d.tai_khoan)?;
        meta_set(&tx, "don_vi", &d.don_vi)?;
        tx.commit()?;
        Ok(())
    }

    /// Con trỏ `seq` đã áp tới; `None` = cần ảnh chụp.
    pub fn con_tro(&self) -> KetQua<Option<i64>> {
        Ok(meta_get(&self.conn, "con_tro")?.and_then(|s| s.parse().ok()))
    }

    /// Lần kéo `thay-doi`/ảnh chụp thành công cuối (mili-giây Unix theo đồng hồ thực); `None` = chưa có.
    pub fn keo_cuoi_ms(&self) -> KetQua<Option<i64>> {
        Ok(meta_get(&self.conn, "keo_cuoi")?.and_then(|s| s.parse().ok()))
    }

    /// Ghi mốc kéo thành công cuối (bền qua lần mở app - Android dừng tiến trình thường xuyên).
    pub fn dat_keo_cuoi_ms(&mut self, ms: i64) -> KetQua<()> {
        meta_set(&self.conn, "keo_cuoi", &ms.to_string())
    }

    /// Bỏ con trỏ (sau `410 can_tai_lai` / đóng `4409`): lần đồng bộ kế bắt đầu bằng ảnh chụp. Bản ghi cũ GIỮ để giao diện
    /// còn hiển thị tới khi ảnh chụp mới thay trọn.
    pub fn can_tai_lai(&mut self) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        meta_del(&tx, "con_tro")?;
        meta_del(&tx, "anh_seq")?;
        meta_del(&tx, "anh_tiep")?;
        tx.execute("DELETE FROM anh_tam", [])?;
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------ áp từ máy chủ

    /// Áp một trang thay đổi (HTTP hoặc WebSocket) và dời con trỏ tới `den` - một giao dịch. `den` nhỏ hơn con trỏ hiện
    /// tại (thông điệp cũ tới muộn) ⇒ vẫn áp bản ghi theo `version` nhưng không lùi con trỏ.
    pub fn ap_trang(&mut self, t: &TrangThayDoi) -> KetQua<TomTat> {
        let mut tom = TomTat::default();
        let tx = self.conn.transaction()?;
        for p in &t.thay_doi {
            match p {
                PhanTu::BanGhi(b) => {
                    if ghi_neu_moi_hon(&tx, "ban_ghi", b)? {
                        tom.cap_nhat += 1;
                    }
                }
                PhanTu::ThuHoi { kieu, id, seq } | PhanTu::Xoa { kieu, id, seq } => {
                    // Văn bản: `seq` là của chính lần đổi làm mất quyền xem. Bản đang giữ mới hơn (khôi phục về bằng kết quả lệnh trước khi `thu_hoi` của
                    // lần xoá tới) ⇒ thông điệp cũ, bỏ qua. Loại khác luôn xoá.
                    tom.xoa += tx.execute(
                        "DELETE FROM ban_ghi WHERE kieu = ?1 AND id = ?2 AND (kieu <> 'van_ban' OR seq <= ?3)",
                        params![kieu.ten(), id, seq],
                    )?;
                }
            }
        }
        let cu: Option<i64> = meta_get(&tx, "con_tro")?.and_then(|s| s.parse().ok());
        // Chưa có con trỏ (đang chờ ảnh chụp) ⇒ không đặt: con trỏ chỉ sinh từ ảnh chụp trọn vẹn.
        if let Some(cu) = cu
            && t.den > cu
        {
            meta_set(&tx, "con_tro", &t.den.to_string())?;
        }
        let co_van_ban = t.thay_doi.iter().any(|p| {
            matches!(
                p,
                PhanTu::BanGhi(BanGhi {
                    kieu: Kieu::VanBan,
                    ..
                }) | PhanTu::ThuHoi {
                    kieu: Kieu::VanBan,
                    ..
                } | PhanTu::Xoa {
                    kieu: Kieu::VanBan,
                    ..
                }
            )
        });
        if co_van_ban {
            tom.tep_bo = crate::tep::khop_tep(&tx)?;
        }
        tx.commit()?;
        Ok(tom)
    }

    /// Ảnh chụp đang tải dở: `(seq, trang_tiep)` để tải tiếp sau khi app khởi động lại.
    pub fn anh_dang_do(&self) -> KetQua<Option<(i64, String)>> {
        let seq = meta_get(&self.conn, "anh_seq")?.and_then(|s| s.parse().ok());
        let tiep = meta_get(&self.conn, "anh_tiep")?;
        Ok(seq.zip(tiep))
    }

    /// Áp một trang ảnh chụp. Trang đầu (`tiep_truoc == None`) xoá phần tải dở cũ. Trang cuối (`trang_tiep == None`) thay
    /// TRỌN `ban_ghi` bằng ảnh chụp và đặt con trỏ = `seq` - một giao dịch. Trả `true` khi đã xong ảnh chụp.
    pub fn ap_trang_anh(&mut self, dau: bool, t: &TrangAnhChup) -> KetQua<bool> {
        let tx = self.conn.transaction()?;
        if dau {
            tx.execute("DELETE FROM anh_tam", [])?;
            meta_set(&tx, "anh_seq", &t.seq.to_string())?;
        } else {
            let seq: Option<i64> = meta_get(&tx, "anh_seq")?.and_then(|s| s.parse().ok());
            if seq != Some(t.seq) {
                // Trang không thuộc ảnh chụp đang tải (không xảy ra với máy chủ đúng) ⇒ bỏ dở, làm lại từ đầu.
                tx.execute("DELETE FROM anh_tam", [])?;
                meta_del(&tx, "anh_seq")?;
                meta_del(&tx, "anh_tiep")?;
                tx.commit()?;
                return Err(Loi::ThongDiep(crate::loi::SaiThongDiep::Truong("seq")));
            }
        }
        for b in &t.ban_ghi {
            ghi_neu_moi_hon(&tx, "anh_tam", b)?;
        }
        let xong = t.trang_tiep.is_none();
        let mut bo = 0;
        if let Some(tiep) = &t.trang_tiep {
            meta_set(&tx, "anh_tiep", tiep)?;
        } else {
            // Bản ghi đã có trong bản đệm mà MỚI hơn ảnh chụp (tới qua kết quả lệnh) vẫn bị thay: sau đó kéo `thay-doi` từ
            // `seq` sẽ đưa lại bản mới - đúng hơn giữ bản người dùng có thể đã mất quyền thấy.
            tx.execute("DELETE FROM ban_ghi", [])?;
            tx.execute(
                "INSERT INTO ban_ghi SELECT kieu, id, version, seq, du_lieu FROM anh_tam",
                [],
            )?;
            tx.execute("DELETE FROM anh_tam", [])?;
            meta_del(&tx, "anh_seq")?;
            meta_del(&tx, "anh_tiep")?;
            meta_set(&tx, "con_tro", &t.seq.to_string())?;
            bo = crate::tep::khop_tep(&tx)?;
        }
        tx.commit()?;
        self.tep_bo += bo;
        Ok(xong)
    }

    /// Số tệp chưa gửi bị bỏ vì ảnh chụp mới không còn văn bản của chúng, tính từ lần gọi trước.
    pub fn lay_tep_bo(&mut self) -> usize {
        std::mem::take(&mut self.tep_bo)
    }

    /// Áp một bản ghi đơn lẻ (kết quả lệnh) nếu mới hơn; không dời con trỏ.
    pub fn ap_ban_ghi(&mut self, b: &BanGhi) -> KetQua<bool> {
        let tx = self.conn.transaction()?;
        let ghi = ghi_neu_moi_hon(&tx, "ban_ghi", b)?;
        crate::tep::khop_tep(&tx)?;
        tx.commit()?;
        Ok(ghi)
    }

    // ------------------------------------------------------------ đọc cho giao diện

    /// Một bản ghi.
    pub fn doc(&self, kieu: Kieu, id: &str) -> KetQua<Option<BanGhi>> {
        let r = self
            .conn
            .query_row(
                "SELECT id, version, seq, du_lieu FROM ban_ghi WHERE kieu = ?1 AND id = ?2",
                [kieu.ten(), id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get::<_, String>(3)?,
                    ))
                },
            )
            .optional()?;
        match r {
            Some((id, v, s, d)) => doc_ban_ghi(kieu.ten(), id, v, s, &d),
            None => Ok(None),
        }
    }

    /// Mọi bản ghi một loại, theo `id` (UUIDv7 ⇒ theo thời điểm tạo).
    pub fn danh_sach(&self, kieu: Kieu) -> KetQua<Vec<BanGhi>> {
        let mut st = self
            .conn
            .prepare("SELECT id, version, seq, du_lieu FROM ban_ghi WHERE kieu = ?1 ORDER BY id")?;
        let dong = st.query_map([kieu.ten()], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        let mut ra = Vec::new();
        for d in dong {
            let (id, v, s, du) = d?;
            if let Some(b) = doc_ban_ghi(kieu.ten(), id, v, s, &du)? {
                ra.push(b);
            }
        }
        Ok(ra)
    }

    /// Số bản ghi một loại.
    pub fn dem(&self, kieu: Kieu) -> KetQua<i64> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM ban_ghi WHERE kieu = ?1",
            [kieu.ten()],
            |r| r.get(0),
        )?)
    }

    /// Mã nhắc/đôn đốc GỬI CHO tài khoản của thiết bị mà máy chủ chưa ghi nhận đã tới (`nhac.da_toi` /
    /// `don_doc.toi_luc` trống), cũ trước, tối đa `gioi_han` (dong-bo.md mục 5). Chưa kích hoạt ⇒ rỗng.
    pub fn cho_bao_da_toi(&self, gioi_han: usize) -> KetQua<Vec<String>> {
        let mut st = self.conn.prepare_cached(
            "SELECT id FROM ban_ghi
             WHERE kieu IN ('nhac', 'don_doc')
               AND json_extract(du_lieu, '$.nguoi_nhan') = (SELECT gia_tri FROM meta WHERE khoa = 'tai_khoan')
               AND ((kieu = 'nhac' AND json_extract(du_lieu, '$.da_toi') IS NULL)
                 OR (kieu = 'don_doc' AND json_extract(du_lieu, '$.toi_luc') IS NULL))
             ORDER BY seq LIMIT ?1",
        )?;
        let gioi_han = i64::try_from(gioi_han).unwrap_or(i64::MAX);
        let ra = st
            .query_map([gioi_han], |r| r.get(0))?
            .collect::<Result<Vec<String>, _>>()?;
        Ok(ra)
    }

    /// Xoá nhắc (`nhac`) có `ngay` cũ hơn [`NHAC_GIU_NGAY`] ngày tính theo giờ Việt Nam lúc `bay_gio_ms`. Máy chủ xoá nhắc cũ trong
    /// bảo trì hằng ngày nhưng KHÔNG gửi `xoa` (dong-bo.md mục 5) - không dọn thì bản đệm tích mãi, và nhắc cũ còn trống `da_toi`
    /// bị gửi lại mỗi kết nối. Nhắc thiếu `ngay` hoặc `ngay` không phải chuỗi giữ nguyên (so chuỗi `YYYY-MM-DD`; trong SQLite số luôn
    /// nhỏ hơn chuỗi nên phải lọc kiểu). Trả số bản ghi đã xoá.
    pub fn don_nhac_cu(&mut self, bay_gio_ms: i64) -> KetQua<usize> {
        let n = self.conn.execute(
            "DELETE FROM ban_ghi WHERE kieu = 'nhac'
               AND json_type(du_lieu, '$.ngay') = 'text'
               AND json_extract(du_lieu, '$.ngay') < date(?1 / 1000, 'unixepoch', '+7 hours', ?2)",
            params![bay_gio_ms, format!("-{NHAC_GIU_NGAY} days")],
        )?;
        Ok(n)
    }

    // ------------------------------------------------------------ hàng đợi lệnh

    /// Xếp một lệnh người dùng vừa thao tác; trả `khoa` (UUIDv7 mới - lệnh này luôn gửi với khoá đó).
    pub fn them_lenh(
        &mut self,
        loai: &str,
        id: Option<&str>,
        base_version: Option<i64>,
        du_lieu: Map<String, Value>,
    ) -> KetQua<String> {
        let moi = LenhMoi {
            loai: loai.to_owned(),
            id: id.map(ToOwned::to_owned),
            base_version,
            du_lieu,
        };
        Ok(self.them_nhieu_lenh(vec![moi])?.remove(0))
    }

    /// Xếp cả lô (thao tác trên nhiều văn bản) trong MỘT giao dịch: đủ mọi lệnh hoặc không lệnh nào. Tối đa [`TRAN_LO`] lệnh. Trả `khoa`
    /// theo đúng thứ tự.
    pub fn them_nhieu_lenh(&mut self, ds: Vec<LenhMoi>) -> KetQua<Vec<String>> {
        if ds.is_empty() || ds.len() > TRAN_LO {
            return Err(Loi::LenhSai("số lệnh"));
        }
        let luc = bay_gio();
        let tx = self.conn.transaction()?;
        let mut ra = Vec::with_capacity(ds.len());
        for l in ds {
            if !la_ma(&l.loai) {
                return Err(Loi::LenhSai("loai"));
            }
            if l.id.as_deref().is_some_and(|i| !la_uuid_v7(i)) {
                return Err(Loi::LenhSai("id"));
            }
            if l.base_version.is_some_and(|b| !(1..=SO_AN_TOAN).contains(&b)) {
                return Err(Loi::LenhSai("base_version"));
            }
            let du = Value::Object(l.du_lieu).to_string();
            if du.len() > TRAN_DU_LIEU_LENH {
                return Err(Loi::LenhSai("du_lieu quá lớn"));
            }
            let khoa = uuid_moi();
            tx.execute(
                "INSERT INTO lenh_cho (khoa, loai, id, base_version, du_lieu, tao_luc) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![khoa, l.loai, l.id, l.base_version, du, luc],
            )?;
            ra.push(khoa);
        }
        tx.commit()?;
        Ok(ra)
    }

    /// Gộp thêm trường vào lệnh đang chờ CHƯA từng gửi (người dùng sửa tiếp khi chưa có mạng). Lệnh đã rời máy ⇒ `false`
    /// (có thể máy chủ đã áp bản cũ; gửi lại cùng `khoa` sẽ trả `trung` và nuốt mất phần gộp) - giao diện xếp lệnh mới.
    pub fn gop_lenh(&mut self, khoa: &str, them: Map<String, Value>) -> KetQua<bool> {
        let tx = self.conn.transaction()?;
        let cu: Option<String> = tx
            .query_row(
                "SELECT du_lieu FROM lenh_cho WHERE khoa = ?1 AND da_gui = 0",
                [khoa],
                |r| r.get(0),
            )
            .optional()?;
        let Some(cu) = cu else { return Ok(false) };
        let mut d: Map<String, Value> =
            serde_json::from_str(&cu).map_err(|_| Loi::LenhSai("du_lieu trong hàng đợi hỏng"))?;
        d.extend(them);
        let du = Value::Object(d).to_string();
        if du.len() > TRAN_DU_LIEU_LENH {
            return Err(Loi::LenhSai("du_lieu quá lớn"));
        }
        tx.execute(
            "UPDATE lenh_cho SET du_lieu = ?1 WHERE khoa = ?2",
            [du, khoa.to_owned()],
        )?;
        tx.commit()?;
        Ok(true)
    }

    /// Lệnh đang chờ, theo thứ tự gửi (giao diện "Chưa gửi").
    pub fn lenh_cho(&self) -> KetQua<Vec<Lenh>> {
        self.lay_lenh(usize::MAX, usize::MAX, false)
    }

    /// Số lệnh đang chờ.
    pub fn so_lenh_cho(&self) -> KetQua<i64> {
        Ok(self
            .conn
            .query_row("SELECT count(*) FROM lenh_cho", [], |r| r.get(0))?)
    }

    /// Lô kế để gửi: tối đa `gioi_han` (≤ 100) lệnh theo thứ tự, thân dưới trần, và mỗi bản ghi đích MỘT lệnh - lệnh sau
    /// cho cùng bản ghi chờ lô sau để `base_version` của nó được dời theo kết quả lệnh trước (xem [`Self::xu_ly_ket_qua`]).
    pub fn lay_lo(&self, gioi_han: usize) -> KetQua<Vec<Lenh>> {
        self.lay_lenh(gioi_han.clamp(1, TRAN_LO), TRAN_THAN_GUI, true)
    }

    fn lay_lenh(&self, gioi_han: usize, tran_than: usize, mot_lenh_moi_id: bool) -> KetQua<Vec<Lenh>> {
        let mut st = self
            .conn
            .prepare("SELECT khoa, loai, id, base_version, du_lieu FROM lenh_cho ORDER BY thu_tu")?;
        let mut dong = st.query([])?;
        let mut ra: Vec<Lenh> = Vec::new();
        let mut co = 64usize;
        while let Some(r) = dong.next()? {
            if ra.len() >= gioi_han {
                break;
            }
            let l = doc_lenh(
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                &r.get::<_, String>(4)?,
            )?;
            if mot_lenh_moi_id && l.id.is_some() && ra.iter().any(|x| x.id == l.id) {
                break;
            }
            let them = lenh_json(&l).to_string().len() + 1;
            if !ra.is_empty() && co + them > tran_than {
                break;
            }
            co += them;
            ra.push(l);
        }
        Ok(ra)
    }

    /// [`Self::lay_lo`] rồi [`Self::danh_dau_da_gui`] trong một lần mượn `&mut self` (bộ máy giữ một khoá cho cả hai bước) -
    /// không lệnh nào trong lô gộp thêm được sau khi đã đọc.
    pub fn lay_lo_de_gui(&mut self, gioi_han: usize) -> KetQua<Vec<Lenh>> {
        let lo = self.lay_lo(gioi_han)?;
        if !lo.is_empty() {
            self.danh_dau_da_gui(&lo)?;
        }
        Ok(lo)
    }

    /// Đánh dấu lệnh sắp rời máy - gọi TRƯỚC khi gửi (bền trước khi mạng có thể đã nhận).
    pub fn danh_dau_da_gui(&mut self, lo: &[Lenh]) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        for l in lo {
            tx.execute("UPDATE lenh_cho SET da_gui = 1 WHERE khoa = ?1", [&l.khoa])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Áp kết quả một lô - một giao dịch:
    /// - `ap`/`trung` ⇒ lệnh rời hàng đợi; bản ghi kèm theo áp nếu mới hơn. Nếu bản ghi trả về đúng `base_version + 1`
    ///   (chỉ lệnh này đổi nó), các lệnh SAU cho cùng bản ghi đang dựa trên `base_version` cũ được dời lên phiên bản mới -
    ///   để lần sửa thứ hai của chính người dùng không bị coi là xung đột với lần thứ nhất. Nhảy hơn 1 (có người khác sửa
    ///   chen giữa) ⇒ KHÔNG dời: máy chủ tự trộn theo trường hoặc trả `xung_dot` - không bao giờ che xung đột thật.
    /// - `tu_choi` ⇒ chuyển sang `lenh_loi` kèm `ma_loi`; bản ghi kèm theo (vd. bản mới nhất khi `xung_dot`) áp nếu mới hơn.
    /// - Lệnh trong lô mà máy chủ không trả kết quả: giữ trong hàng đợi (gửi lại cùng `khoa`).
    pub fn xu_ly_ket_qua(&mut self, lo: &[Lenh], ket_qua: &[KetQuaLenh]) -> KetQua<TomTat> {
        let mut tom = TomTat::default();
        let luc = bay_gio();
        let tx = self.conn.transaction()?;
        for k in ket_qua {
            let Some(l) = lo.iter().find(|l| l.khoa == k.khoa) else {
                continue;
            };
            if let Some(b) = &k.ban_ghi
                && crate::tep::ghi_neu_con(&tx, b)?
            {
                tom.cap_nhat += 1;
            }
            match k.ket_qua {
                LoaiKetQua::Ap | LoaiKetQua::Trung => {
                    tom.lenh_xong += tx.execute("DELETE FROM lenh_cho WHERE khoa = ?1", [&l.khoa])?;
                    // Văn bản vừa xoá rời danh sách ngay, không chờ `thu_hoi`. Bản đệm đã mang bản đổi SAU lần xoá (người khác vừa khôi phục, thay
                    // đổi tới trước trả lời này) ⇒ giữ: máy chủ không gửi lại nó. So `seq` của lần xoá: phiên bản có thể đã tăng ngay trước lần xoá
                    // (lệnh khác cùng lô, tệp vừa gửi xong).
                    if matches!(l.loai.as_str(), "xoa_van_ban" | "xoa_han_van_ban") {
                        tom.xoa += tx.execute(
                            "DELETE FROM ban_ghi WHERE kieu = 'van_ban' AND id = ?1 AND (version <= ?2 OR seq < ?3)",
                            params![l.id, l.base_version, k.seq],
                        )?;
                    }
                    if let (Some(id), Some(b)) = (&l.id, &k.ban_ghi)
                        && b.id == *id
                        && b.version == l.base_version.unwrap_or(0) + 1
                    {
                        tx.execute(
                            "UPDATE lenh_cho SET base_version = ?1 WHERE id = ?2 AND base_version IS ?3",
                            params![b.version, id, l.base_version],
                        )?;
                    }
                }
                LoaiKetQua::TuChoi => {
                    let ma = k.ma_loi.as_deref().unwrap_or("tu_choi");
                    tom.lenh_loi += chuyen_loi(&tx, &l.khoa, ma, luc)?;
                }
            }
        }
        tom.tep_bo = crate::tep::khop_tep(&tx)?;
        tx.commit()?;
        Ok(tom)
    }

    /// Chuyển một lệnh sang `lenh_loi` (máy chủ từ chối cả yêu cầu chỉ chứa lệnh này: `400`/`413`).
    pub fn chuyen_lenh_loi(&mut self, khoa: &str, ma_loi: &str) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        chuyen_loi(&tx, khoa, ma_loi, bay_gio())?;
        tx.commit()?;
        Ok(())
    }

    /// Lệnh bị từ chối, mới nhất trước.
    pub fn lenh_loi(&self) -> KetQua<Vec<LenhLoi>> {
        let mut st = self.conn.prepare(
            "SELECT khoa, loai, id, base_version, du_lieu, ma_loi, luc FROM lenh_loi ORDER BY luc DESC, khoa",
        )?;
        let mut dong = st.query([])?;
        let mut ra = Vec::new();
        while let Some(r) = dong.next()? {
            let lenh = doc_lenh(
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                &r.get::<_, String>(4)?,
            )?;
            ra.push(LenhLoi {
                lenh,
                ma_loi: r.get(5)?,
                luc: r.get(6)?,
            });
        }
        Ok(ra)
    }

    /// Người dùng thử lại một lệnh bị từ chối (vd. sau xung đột, đã xem bản mới nhất): trở lại CUỐI hàng đợi với cùng
    /// `khoa` (máy chủ chỉ nhớ lệnh đã áp - lệnh bị từ chối được xét lại), `base_version` mới nếu có.
    pub fn thu_lai_lenh_loi(&mut self, khoa: &str, base_version: Option<i64>) -> KetQua<bool> {
        if base_version.is_some_and(|b| !(1..=SO_AN_TOAN).contains(&b)) {
            return Err(Loi::LenhSai("base_version"));
        }
        let tx = self.conn.transaction()?;
        let n = tx.execute(
            "INSERT INTO lenh_cho (khoa, loai, id, base_version, du_lieu, tao_luc)
             SELECT khoa, loai, id, coalesce(?2, base_version), du_lieu, tao_luc FROM lenh_loi WHERE khoa = ?1",
            params![khoa, base_version],
        )?;
        tx.execute("DELETE FROM lenh_loi WHERE khoa = ?1", [khoa])?;
        tx.commit()?;
        Ok(n > 0)
    }

    /// Người dùng bỏ một lệnh bị từ chối.
    pub fn bo_lenh_loi(&mut self, khoa: &str) -> KetQua<bool> {
        Ok(self
            .conn
            .execute("DELETE FROM lenh_loi WHERE khoa = ?1", [khoa])?
            > 0)
    }

    // ------------------------------------------------------------ thu hồi

    /// Xoá SẠCH bản đệm (thiết bị/tài khoản bị thu hồi - `401 thu_hoi` + `xoa_ban_dem`): mọi bản ghi, hàng đợi, lệnh lỗi,
    /// danh tính, con trỏ - một giao dịch (`secure_delete` ghi đè trang), rồi `VACUUM` thu hồi trang trống. App xoá tiếp tệp
    /// và khoá trong kho khoá nền tảng ([`xoa_tep`]).
    pub fn xoa_sach(&mut self) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        for bang in [
            "ban_ghi", "anh_tam", "lenh_cho", "lenh_loi", "tep_dem", "tep_gui", "meta",
        ] {
            tx.execute(&format!("DELETE FROM {bang}"), [])?;
        }
        tx.commit()?;
        self.conn
            .execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);")?;
        Ok(())
    }
}

fn chuyen_loi(tx: &Transaction<'_>, khoa: &str, ma: &str, luc: i64) -> KetQua<usize> {
    let ma = if la_ma(ma) { ma } else { "tu_choi" };
    let n = tx.execute(
        "INSERT OR REPLACE INTO lenh_loi (khoa, loai, id, base_version, du_lieu, tao_luc, ma_loi, luc)
         SELECT khoa, loai, id, base_version, du_lieu, tao_luc, ?2, ?3 FROM lenh_cho WHERE khoa = ?1",
        params![khoa, ma, luc],
    )?;
    tx.execute("DELETE FROM lenh_cho WHERE khoa = ?1", [khoa])?;
    Ok(n)
}

/// Xoá tệp bản đệm (cùng `-wal`, `-shm`) sau [`BanDem::xoa_sach`] và khi đã đóng kết nối. Tệp không có ⇒ bỏ qua.
pub fn xoa_tep(path: &Path) -> std::io::Result<()> {
    for duoi in ["", "-wal", "-shm", "-journal"] {
        let mut p = path.as_os_str().to_owned();
        p.push(duoi);
        match std::fs::remove_file(&p) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tmylink_core::MemoryKeyProvider;

    fn mo() -> (tempfile::TempDir, BanDem) {
        let d = tempfile::tempdir().unwrap();
        let b = BanDem::mo(
            &d.path().join("dv.db"),
            &MemoryKeyProvider::random().unwrap(),
            true,
        )
        .unwrap();
        (d, b)
    }

    fn bg(kieu: Kieu, id: &str, version: i64, ten: &str) -> BanGhi {
        let mut du_lieu = Map::new();
        du_lieu.insert("ten".into(), Value::from(ten));
        BanGhi {
            kieu,
            id: id.into(),
            version,
            seq: version,
            du_lieu,
        }
    }

    fn obj(s: &str) -> Map<String, Value> {
        serde_json::from_str(s).unwrap()
    }

    #[test]
    fn tep_ma_hoa_va_sai_khoa_bi_tu_choi() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db");
        let k = MemoryKeyProvider::random().unwrap();
        let mut b = BanDem::mo(&p, &k, true).unwrap();
        b.them_lenh("tao_van_ban", None, None, obj(r#"{"trich_yeu":"BÍ MẬT ĐỆM"}"#))
            .unwrap();
        drop(b);
        let tho = std::fs::read(&p).unwrap();
        assert!(
            !tho.windows(15).any(|w| w == b"SQLite format 3"),
            "tệp phải mã hoá"
        );
        assert!(matches!(
            BanDem::mo(&p, &MemoryKeyProvider::random().unwrap(), false),
            Err(Loi::Kho(_))
        ));
        assert_eq!(BanDem::mo(&p, &k, false).unwrap().so_lenh_cho().unwrap(), 1);
    }

    #[test]
    fn anh_chup_thay_tron_khi_du_trang_cuoi() {
        let (_d, mut b) = mo();
        let a = uuid_moi();
        let c = uuid_moi();
        assert_eq!(b.con_tro().unwrap(), None);
        // Trang đầu: chưa đổi gì nhìn thấy được.
        let t1 = TrangAnhChup {
            ban_ghi: vec![bg(Kieu::BoPhan, &a, 1, "A")],
            seq: 10,
            trang_tiep: Some("x".into()),
        };
        assert!(!b.ap_trang_anh(true, &t1).unwrap());
        assert_eq!(b.dem(Kieu::BoPhan).unwrap(), 0);
        assert_eq!(b.anh_dang_do().unwrap(), Some((10, "x".into())));
        // Trang lệch seq ⇒ bỏ dở.
        let lech = TrangAnhChup {
            ban_ghi: vec![],
            seq: 11,
            trang_tiep: None,
        };
        assert!(b.ap_trang_anh(false, &lech).is_err());
        assert_eq!(b.anh_dang_do().unwrap(), None);
        assert!(!b.ap_trang_anh(true, &t1).unwrap());
        let t2 = TrangAnhChup {
            ban_ghi: vec![bg(Kieu::VanBan, &c, 2, "C")],
            seq: 10,
            trang_tiep: None,
        };
        assert!(b.ap_trang_anh(false, &t2).unwrap());
        assert_eq!(b.con_tro().unwrap(), Some(10));
        assert_eq!(b.dem(Kieu::BoPhan).unwrap() + b.dem(Kieu::VanBan).unwrap(), 2);
        // Ảnh chụp mới không còn `a` ⇒ `a` biến mất.
        b.can_tai_lai().unwrap();
        assert_eq!(b.con_tro().unwrap(), None);
        assert!(
            b.ap_trang_anh(
                true,
                &TrangAnhChup {
                    ban_ghi: vec![bg(Kieu::VanBan, &c, 3, "C3")],
                    seq: 20,
                    trang_tiep: None
                }
            )
            .unwrap()
        );
        assert_eq!(b.dem(Kieu::BoPhan).unwrap(), 0);
        assert_eq!(b.doc(Kieu::VanBan, &c).unwrap().unwrap().version, 3);
    }

    #[test]
    fn trang_thay_doi_chi_tien_version_va_xoa_khi_thu_hoi() {
        let (_d, mut b) = mo();
        let a = uuid_moi();
        assert!(
            b.ap_trang_anh(
                true,
                &TrangAnhChup {
                    ban_ghi: vec![bg(Kieu::VanBan, &a, 2, "v2")],
                    seq: 5,
                    trang_tiep: None
                }
            )
            .unwrap()
        );
        // Bản cũ hơn tới muộn: không ghi đè; `den` nhỏ hơn không lùi con trỏ.
        let cu = TrangThayDoi {
            thay_doi: vec![PhanTu::BanGhi(bg(Kieu::VanBan, &a, 1, "v1"))],
            den: 3,
            con_nua: false,
        };
        assert_eq!(b.ap_trang(&cu).unwrap().cap_nhat, 0);
        assert_eq!(b.con_tro().unwrap(), Some(5));
        let moi = TrangThayDoi {
            thay_doi: vec![PhanTu::BanGhi(bg(Kieu::VanBan, &a, 3, "v3"))],
            den: 8,
            con_nua: false,
        };
        assert_eq!(b.ap_trang(&moi).unwrap().cap_nhat, 1);
        assert_eq!(b.doc(Kieu::VanBan, &a).unwrap().unwrap().du_lieu["ten"], "v3");
        assert_eq!(b.con_tro().unwrap(), Some(8));
        let th = TrangThayDoi {
            thay_doi: vec![PhanTu::ThuHoi {
                kieu: Kieu::VanBan,
                id: a.clone(),
                seq: 9,
            }],
            den: 9,
            con_nua: false,
        };
        assert_eq!(b.ap_trang(&th).unwrap().xoa, 1);
        assert!(b.doc(Kieu::VanBan, &a).unwrap().is_none());
    }

    #[test]
    fn lo_mot_lenh_moi_ban_ghi_va_doi_base_version() {
        let (_d, mut b) = mo();
        let x = uuid_moi();
        let y = uuid_moi();
        b.ap_ban_ghi(&bg(Kieu::VanBan, &x, 4, "x4")).unwrap();
        let k1 = b
            .them_lenh(
                "sua_thong_tin_so",
                Some(&x),
                Some(4),
                obj(r#"{"ghi_chu_so":"1"}"#),
            )
            .unwrap();
        let k2 = b
            .them_lenh("sua_thong_tin_so", Some(&y), Some(1), obj("{}"))
            .unwrap();
        let k3 = b
            .them_lenh(
                "sua_thong_tin_so",
                Some(&x),
                Some(4),
                obj(r#"{"ghi_chu_so":"2"}"#),
            )
            .unwrap();
        let lo = b.lay_lo_de_gui(100).unwrap();
        assert_eq!(
            lo.iter().map(|l| l.khoa.as_str()).collect::<Vec<_>>(),
            [k1.as_str(), k2.as_str()],
            "lệnh thứ hai cho x chờ lô sau"
        );
        assert!(
            !b.gop_lenh(&k1, obj(r#"{"a":1}"#)).unwrap(),
            "đã rời máy ⇒ không gộp"
        );
        assert!(b.gop_lenh(&k3, obj(r#"{"ghi_chu_tien_do":"z"}"#)).unwrap());
        let mut moi = bg(Kieu::VanBan, &x, 5, "x5");
        moi.du_lieu.insert("id".into(), Value::from(x.clone()));
        let kq = vec![
            KetQuaLenh {
                khoa: k1.clone(),
                ket_qua: LoaiKetQua::Ap,
                ma_loi: None,
                seq: Some(5),
                ban_ghi: Some(moi),
            },
            KetQuaLenh {
                khoa: k2.clone(),
                ket_qua: LoaiKetQua::TuChoi,
                ma_loi: Some("khong_du_quyen".into()),
                seq: None,
                ban_ghi: None,
            },
        ];
        let t = b.xu_ly_ket_qua(&lo, &kq).unwrap();
        assert_eq!((t.lenh_xong, t.lenh_loi, t.cap_nhat), (1, 1, 1));
        let con = b.lenh_cho().unwrap();
        assert_eq!(con.len(), 1);
        assert_eq!(con[0].base_version, Some(5), "đúng base+1 ⇒ dời");
        assert_eq!(con[0].du_lieu["ghi_chu_tien_do"], "z");
        let loi = b.lenh_loi().unwrap();
        assert_eq!(
            (loi[0].lenh.khoa.as_str(), loi[0].ma_loi.as_str()),
            (k2.as_str(), "khong_du_quyen")
        );
        assert!(b.thu_lai_lenh_loi(&k2, Some(2)).unwrap());
        assert_eq!(
            b.lenh_cho()
                .unwrap()
                .last()
                .map(|l| (l.khoa.clone(), l.base_version)),
            Some((k2, Some(2)))
        );
        assert_eq!(b.lenh_loi().unwrap(), []);
    }

    #[test]
    fn khong_doi_base_version_khi_co_nguoi_khac_chen_giua() {
        let (_d, mut b) = mo();
        let x = uuid_moi();
        let k1 = b
            .them_lenh("sua_thong_tin_so", Some(&x), Some(4), obj("{}"))
            .unwrap();
        b.them_lenh("sua_thong_tin_so", Some(&x), Some(4), obj("{}"))
            .unwrap();
        let lo = b.lay_lo(100).unwrap();
        let mut moi = bg(Kieu::VanBan, &x, 7, "x7");
        moi.du_lieu.insert("id".into(), Value::from(x.clone()));
        b.xu_ly_ket_qua(
            &lo,
            &[KetQuaLenh {
                khoa: k1,
                ket_qua: LoaiKetQua::Ap,
                ma_loi: None,
                seq: Some(7),
                ban_ghi: Some(moi),
            }],
        )
        .unwrap();
        assert_eq!(b.lenh_cho().unwrap()[0].base_version, Some(4));
    }

    #[test]
    fn xep_ca_lo_du_het_hoac_khong_gi() {
        let (_d, mut b) = mo();
        let l = |id: &String| LenhMoi {
            loai: "xoa_van_ban".into(),
            id: Some(id.clone()),
            base_version: Some(1),
            du_lieu: Map::new(),
        };
        let ids: Vec<String> = (0..TRAN_LO).map(|_| uuid_moi()).collect();
        let mut hong: Vec<LenhMoi> = ids.iter().take(3).map(l).collect();
        hong.push(l(&"khong-phai-uuid".to_owned()));
        assert!(matches!(b.them_nhieu_lenh(hong), Err(Loi::LenhSai("id"))));
        assert_eq!(
            b.so_lenh_cho().unwrap(),
            0,
            "lệnh cuối hỏng ⇒ ba lệnh đầu cũng không được xếp"
        );
        assert!(b.them_nhieu_lenh(vec![]).is_err());
        let mut qua: Vec<LenhMoi> = ids.iter().map(l).collect();
        qua.push(l(&uuid_moi()));
        assert!(b.them_nhieu_lenh(qua).is_err());
        let khoa = b.them_nhieu_lenh(ids.iter().map(l).collect()).unwrap();
        let cho = b.lenh_cho().unwrap();
        assert_eq!(cho.iter().map(|c| c.khoa.clone()).collect::<Vec<_>>(), khoa);
        assert_eq!(
            cho.iter().map(|c| c.id.clone().unwrap()).collect::<Vec<_>>(),
            ids,
            "giữ thứ tự"
        );
    }

    /// Xoá được áp ⇒ văn bản rời bản đệm ngay; bản ghi mới hơn (đã được khôi phục) thì giữ.
    #[test]
    fn xoa_duoc_ap_bo_van_ban_tru_khi_da_khoi_phuc() {
        // `bg` đặt `seq` = phiên bản; lần xoá có `seq` 8.
        for (version_trong_dem, con) in [(3, false), (5, false), (9, true)] {
            for ket_qua in [LoaiKetQua::Ap, LoaiKetQua::Trung] {
                let (_d, mut b) = mo();
                let id = uuid_moi();
                b.ap_trang(&TrangThayDoi {
                    thay_doi: vec![PhanTu::BanGhi(bg(Kieu::VanBan, &id, version_trong_dem, "x"))],
                    den: 9,
                    con_nua: false,
                })
                .unwrap();
                b.them_lenh("xoa_van_ban", Some(&id), Some(3), Map::new())
                    .unwrap();
                b.them_lenh("khoi_phuc_van_ban", Some(&id), Some(3), Map::new())
                    .unwrap();
                let lo = b.lay_lo(100).unwrap();
                assert_eq!(lo.len(), 1, "hoàn tác đi sau lệnh xoá, ở lô kế");
                let t = b
                    .xu_ly_ket_qua(
                        &lo,
                        &[KetQuaLenh {
                            khoa: lo[0].khoa.clone(),
                            ket_qua,
                            ma_loi: None,
                            seq: Some(8),
                            ban_ghi: None,
                        }],
                    )
                    .unwrap();
                assert_eq!(t.xoa, usize::from(!con));
                assert_eq!(b.doc(Kieu::VanBan, &id).unwrap().is_some(), con);
                assert_eq!(b.lenh_cho().unwrap()[0].loai, "khoi_phuc_van_ban");
            }
        }
    }

    #[test]
    fn lenh_tao_roi_sua_dung_base_null() {
        let (_d, mut b) = mo();
        let x = uuid_moi();
        let k1 = b.them_lenh("tao_van_ban", Some(&x), None, obj("{}")).unwrap();
        b.them_lenh("sua_thong_tin_so", Some(&x), None, obj("{}"))
            .unwrap();
        let lo = b.lay_lo(100).unwrap();
        assert_eq!(lo.len(), 1);
        let mut moi = bg(Kieu::VanBan, &x, 1, "x1");
        moi.du_lieu.insert("id".into(), Value::from(x.clone()));
        b.xu_ly_ket_qua(
            &lo,
            &[KetQuaLenh {
                khoa: k1,
                ket_qua: LoaiKetQua::Ap,
                ma_loi: None,
                seq: Some(1),
                ban_ghi: Some(moi),
            }],
        )
        .unwrap();
        assert_eq!(b.lenh_cho().unwrap()[0].base_version, Some(1));
    }

    #[test]
    fn lo_cat_theo_so_luong_va_co_than() {
        let (_d, mut b) = mo();
        for _ in 0..150 {
            b.them_lenh("tao_van_ban", Some(&uuid_moi()), None, obj("{}"))
                .unwrap();
        }
        assert_eq!(b.lay_lo(100).unwrap().len(), 100);
        assert_eq!(b.lay_lo(1).unwrap().len(), 1);
        let (_d2, mut b2) = mo();
        let lon = format!(r#"{{"ghi_chu_so":"{}"}}"#, "x".repeat(60_000));
        for _ in 0..10 {
            b2.them_lenh("tao_van_ban", Some(&uuid_moi()), None, obj(&lon))
                .unwrap();
        }
        let lo = b2.lay_lo(100).unwrap();
        assert_eq!(lo.len(), 4, "4 × ~60 KB < 240 KiB, lệnh thứ 5 vượt trần");
        assert!(crate::thong_diep::dung_lo(&lo).len() <= TRAN_THAN_GUI);
        assert!(
            b2.them_lenh(
                "x",
                None,
                None,
                obj(&format!(r#"{{"a":"{}"}}"#, "x".repeat(70_000)))
            )
            .is_err()
        );
        assert!(b2.them_lenh("Sai Loai", None, None, obj("{}")).is_err());
        assert!(
            b2.them_lenh("x", Some("khong-phai-uuid"), None, obj("{}"))
                .is_err()
        );
    }

    #[test]
    fn xoa_sach_va_danh_tinh() {
        let (d, mut b) = mo();
        let dt = DanhTinh {
            thiet_bi: uuid_moi(),
            tai_khoan: uuid_moi(),
            don_vi: uuid_moi(),
        };
        b.dat_danh_tinh(&dt).unwrap();
        assert_eq!(b.danh_tinh().unwrap(), Some(dt.clone()));
        let khac = DanhTinh {
            thiet_bi: uuid_moi(),
            ..dt
        };
        assert!(b.dat_danh_tinh(&khac).is_err());
        b.ap_trang_anh(
            true,
            &TrangAnhChup {
                ban_ghi: vec![bg(Kieu::DonVi, &uuid_moi(), 1, "X")],
                seq: 1,
                trang_tiep: None,
            },
        )
        .unwrap();
        b.them_lenh("tao_van_ban", None, None, obj("{}")).unwrap();
        b.xoa_sach().unwrap();
        assert_eq!(
            (
                b.danh_tinh().unwrap(),
                b.con_tro().unwrap(),
                b.so_lenh_cho().unwrap(),
                b.dem(Kieu::DonVi).unwrap()
            ),
            (None, None, 0, 0)
        );
        drop(b);
        let p = d.path().join("dv.db");
        xoa_tep(&p).unwrap();
        assert!(!p.exists());
        xoa_tep(&p).unwrap();
    }

    fn ghi(kieu: Kieu, id: &str, seq: i64, du: &str) -> BanGhi {
        BanGhi {
            kieu,
            id: id.into(),
            version: 1,
            seq,
            du_lieu: obj(du),
        }
    }

    #[test]
    fn don_nhac_cu_xoa_nhac_qua_60_ngay_theo_gio_viet_nam() {
        let (_d, mut b) = mo();
        // 2026-12-23 17:30 UTC = 2026-12-24 00:30 giờ VN ⇒ mốc giữ = 2026-10-25 (60 ngày trước 24/12).
        let luc = 1_798_047_000_000_i64;
        let (cu, bien, moi, sai, dd, so) = (
            uuid_moi(),
            uuid_moi(),
            uuid_moi(),
            uuid_moi(),
            uuid_moi(),
            uuid_moi(),
        );
        for x in [
            ghi(Kieu::Nhac, &cu, 1, r#"{"ngay":"2026-10-24"}"#),
            ghi(Kieu::Nhac, &bien, 2, r#"{"ngay":"2026-10-25"}"#),
            ghi(Kieu::Nhac, &moi, 3, r#"{"ngay":"2026-12-24"}"#),
            ghi(Kieu::Nhac, &sai, 4, r#"{"moc":"dung_han"}"#),
            ghi(Kieu::Nhac, &so, 6, r#"{"ngay":20201224}"#),
            ghi(Kieu::DonDoc, &dd, 5, r#"{"ngay":"2020-01-01"}"#),
        ] {
            assert!(b.ap_ban_ghi(&x).unwrap());
        }
        assert_eq!(b.don_nhac_cu(luc).unwrap(), 1, "chỉ nhắc trước mốc giữ");
        assert!(b.doc(Kieu::Nhac, &cu).unwrap().is_none());
        for id in [&bien, &moi, &sai, &so] {
            assert!(b.doc(Kieu::Nhac, id).unwrap().is_some(), "giữ {id}");
        }
        assert!(b.doc(Kieu::DonDoc, &dd).unwrap().is_some(), "không đụng đôn đốc");
        // 16:59 UTC cùng ngày vẫn là 23:59 ngày 23 giờ VN ⇒ mốc giữ 2026-10-24: không xoá thêm.
        assert_eq!(b.don_nhac_cu(luc - 31 * 60 * 1000).unwrap(), 0);
        assert_eq!(b.don_nhac_cu(luc).unwrap(), 0, "chạy lại không xoá gì");
    }

    #[test]
    fn cho_bao_da_toi_chi_ban_ghi_cua_minh_chua_toi() {
        let (_d, mut b) = mo();
        assert!(b.cho_bao_da_toi(100).unwrap().is_empty(), "chưa kích hoạt");
        let toi = uuid_moi();
        let khac = uuid_moi();
        b.dat_danh_tinh(&DanhTinh {
            thiet_bi: uuid_moi(),
            tai_khoan: toi.clone(),
            don_vi: uuid_moi(),
        })
        .unwrap();
        let (n1, n2, d1, d2, d3) = (uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi());
        for x in [
            ghi(
                Kieu::Nhac,
                &n1,
                5,
                &format!(r#"{{"nguoi_nhan":"{toi}","da_toi":null}}"#),
            ),
            ghi(
                Kieu::Nhac,
                &n2,
                1,
                &format!(r#"{{"nguoi_nhan":"{toi}","da_toi":1700}}"#),
            ),
            ghi(
                Kieu::DonDoc,
                &d1,
                3,
                &format!(r#"{{"nguoi_nhan":"{toi}","toi_luc":null}}"#),
            ),
            // Lãnh đạo thấy đôn đốc gửi người khác: không phải việc của thiết bị này báo tới.
            ghi(
                Kieu::DonDoc,
                &d2,
                2,
                &format!(r#"{{"nguoi_nhan":"{khac}","toi_luc":null}}"#),
            ),
            ghi(Kieu::DonDoc, &d3, 4, &format!(r#"{{"nguoi_nhan":"{toi}"}}"#)),
            ghi(
                Kieu::VanBan,
                &uuid_moi(),
                6,
                &format!(r#"{{"nguoi_nhan":"{toi}"}}"#),
            ),
        ] {
            b.ap_ban_ghi(&x).unwrap();
        }
        assert_eq!(b.cho_bao_da_toi(100).unwrap(), vec![d1.clone(), d3, n1]);
        assert_eq!(b.cho_bao_da_toi(1).unwrap(), vec![d1]);
    }

    #[test]
    fn nang_luoc_do_2_bo_con_tro_de_tai_lai_anh_chup() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db");
        let k = MemoryKeyProvider::random().unwrap();
        let mut b = BanDem::mo(&p, &k, true).unwrap();
        b.ap_trang_anh(
            true,
            &TrangAnhChup {
                ban_ghi: vec![bg(Kieu::VanBan, &uuid_moi(), 1, "giu")],
                seq: 9,
                trang_tiep: None,
            },
        )
        .unwrap();
        b.them_lenh("tao_van_ban", None, None, obj("{}")).unwrap();
        assert_eq!(b.con_tro().unwrap(), Some(9));
        // Giả bản đệm của app trước TT5 mốc B (lược đồ 1).
        b.conn
            .execute_batch("DROP TABLE tep_dem; DROP TABLE tep_gui;")
            .unwrap();
        b.conn.pragma_update(None, "user_version", 1).unwrap();
        drop(b);
        let b = BanDem::mo(&p, &k, false).unwrap();
        assert_eq!(b.con_tro().unwrap(), None, "phải tải lại ảnh chụp");
        assert_eq!(
            b.dem(Kieu::VanBan).unwrap(),
            1,
            "bản ghi cũ giữ tới khi ảnh mới thay"
        );
        assert_eq!(b.so_lenh_cho().unwrap(), 1, "hàng đợi lệnh giữ nguyên");
    }
}
