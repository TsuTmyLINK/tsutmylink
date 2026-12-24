//! Tệp đính kèm trong bản đệm chế độ Đơn vị (TT6, dong-bo.md mục 6): hàng tệp chờ gửi và nội dung tệp đã tải về, đều nằm trong kho mã hoá.
//!
//! Bất biến:
//! - Mất quyền thấy văn bản, tệp bị xoá ⇒ nội dung rời máy trong CÙNG giao dịch áp thay đổi đó ([`don_mo_coi`]).
//! - Nội dung chỉ vào bản đệm khi đúng cỡ và băm SHA-256 mà văn bản khai.
//! - Tệp chờ gửi đã qua bộ kiểm ADR-0017 trước khi vào hàng (máy chủ kiểm lại bằng cùng bộ kiểm).

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use tmylink_core::attachment::{
    AttachmentError, MAX_DOCUMENT_BYTES, MAX_FILE_BYTES, MAX_PER_DOCUMENT, sanitize_name, sha256_hex,
    validate,
};

use crate::ban_dem::{BanDem, bay_gio, ghi_neu_moi_hon};
use crate::loi::{KetQua, Loi};
use crate::thong_diep::{BanGhi, Kieu, la_ma, la_uuid_v7, uuid_moi};

/// Trần nội dung tệp đã tải giữ lại; quá thì bỏ tệp lâu chưa mở nhất (tải lại được).
pub const TRAN_DEM: i64 = 500 * 1024 * 1024;
/// Trần tổng tệp chờ gửi trên máy.
pub const TRAN_CHO_GUI: i64 = 300 * 1024 * 1024;

/// Một tệp máy chủ đã nhận, theo `van_ban.tep[]`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tep {
    /// Mã tệp.
    pub id: String,
    /// Tên (đã làm sạch lại ở máy này: chuỗi từ máy chủ sẽ thành tên tệp trên đĩa khi mở).
    pub ten: String,
    /// Kiểu MIME.
    pub mime: String,
    /// Cỡ (byte).
    pub co: i64,
    /// SHA-256 hex thường.
    pub sha256: String,
    /// Tài khoản tải lên.
    pub nguoi_tai_len: String,
    /// Lúc tải lên (mili-giây Unix).
    pub tai_len_luc: i64,
    /// Nội dung có sẵn trong bản đệm (mở được khi mất mạng).
    pub da_tai: bool,
}

/// Một tệp chờ gửi (không kèm nội dung).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TepGui {
    /// Mã tệp.
    pub id: String,
    /// Văn bản.
    pub van_ban: String,
    /// Tên đã làm sạch.
    pub ten: String,
    /// Kiểu MIME.
    pub mime: String,
    /// Cỡ (byte).
    pub co: i64,
    /// SHA-256 hex thường.
    pub sha256: String,
    /// Mã lỗi khi máy chủ từ chối hẳn; `None` = đang chờ gửi.
    pub ma_loi: Option<String>,
}

fn loi_tep(e: AttachmentError) -> Loi {
    Loi::Kho(tmylink_core::Error::Attachment(e))
}

fn khong_thay() -> Loi {
    Loi::Kho(tmylink_core::Error::AttachmentNotFound)
}

fn doc_tep(v: &Value) -> Option<Tep> {
    let chuoi = |k: &str| v.get(k).and_then(Value::as_str);
    let id = chuoi("id").filter(|s| la_uuid_v7(s))?.to_owned();
    let co = v
        .get("co")
        .and_then(Value::as_i64)
        .filter(|&n| n > 0 && usize::try_from(n).is_ok_and(|n| n <= MAX_FILE_BYTES))?;
    let sha256 = chuoi("sha256")
        .filter(|s| s.len() == 64 && s.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')))?
        .to_owned();
    Some(Tep {
        id,
        ten: sanitize_name(chuoi("ten")?).ok()?,
        mime: chuoi("mime").unwrap_or_default().to_owned(),
        co,
        sha256,
        nguoi_tai_len: chuoi("nguoi_tai_len").unwrap_or_default().to_owned(),
        tai_len_luc: v.get("tai_len_luc").and_then(Value::as_i64).unwrap_or(0),
        da_tai: false,
    })
}

/// Tệp khai trong một văn bản; mục sai khuôn bị bỏ qua.
fn tep_cua(b: &BanGhi) -> impl Iterator<Item = Tep> + '_ {
    b.du_lieu
        .get("tep")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(doc_tep)
}

/// Xoá nội dung tệp mà không văn bản nào trong bản đệm còn khai, và tệp chờ gửi của văn bản không còn thấy. Gọi trong giao dịch áp thay đổi.
pub(crate) fn don_mo_coi(tx: &Connection) -> KetQua<()> {
    tx.execute(
        "DELETE FROM tep_dem WHERE NOT EXISTS (
           SELECT 1 FROM ban_ghi b, json_each(b.du_lieu, '$.tep') j
           WHERE b.kieu = 'van_ban' AND b.id = tep_dem.van_ban AND json_extract(j.value, '$.id') = tep_dem.id)",
        [],
    )?;
    tx.execute(
        "DELETE FROM tep_gui WHERE NOT EXISTS (SELECT 1 FROM ban_ghi b WHERE b.kieu = 'van_ban' AND b.id = tep_gui.van_ban)",
        [],
    )?;
    Ok(())
}

/// Bỏ tệp lâu chưa mở nhất tới khi tổng dưới `toi_da`; `giu` không bao giờ bị bỏ.
fn cat_dem(tx: &Connection, toi_da: i64, giu: &str) -> KetQua<()> {
    tx.execute(
        "DELETE FROM tep_dem WHERE id IN (
           SELECT id FROM (SELECT id, sum(co) OVER (ORDER BY id = ?2 DESC, dung_luc DESC, id) AS cong FROM tep_dem)
           WHERE cong > ?1 AND id <> ?2)",
        params![toi_da, giu],
    )?;
    Ok(())
}

fn ghi_dem(tx: &Connection, id: &str, van_ban: &str, than: &[u8], toi_da: i64) -> KetQua<()> {
    tx.execute(
        "INSERT OR REPLACE INTO tep_dem (id, van_ban, co, dung_luc, than) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            id,
            van_ban,
            i64::try_from(than.len()).unwrap_or(i64::MAX),
            bay_gio(),
            than
        ],
    )?;
    cat_dem(tx, toi_da, id)
}

const COT_GUI: &str = "id, van_ban, ten, mime, co, sha256, ma_loi";

fn doc_gui(r: &rusqlite::Row<'_>) -> rusqlite::Result<TepGui> {
    Ok(TepGui {
        id: r.get(0)?,
        van_ban: r.get(1)?,
        ten: r.get(2)?,
        mime: r.get(3)?,
        co: r.get(4)?,
        sha256: r.get(5)?,
        ma_loi: r.get(6)?,
    })
}

impl BanDem {
    // ------------------------------------------------------------ tệp máy chủ đã nhận

    /// Tệp của một văn bản, theo thứ tự máy chủ trả.
    pub fn tep_van_ban(&self, van_ban: &str) -> KetQua<Vec<Tep>> {
        let Some(b) = self.doc(Kieu::VanBan, van_ban)? else {
            return Ok(Vec::new());
        };
        let mut st = self.conn.prepare("SELECT 1 FROM tep_dem WHERE id = ?1")?;
        tep_cua(&b)
            .map(|mut t| {
                t.da_tai = st.exists([&t.id])?;
                Ok(t)
            })
            .collect()
    }

    fn tim_tep(&self, van_ban: &str, id: &str) -> KetQua<Tep> {
        self.doc(Kieu::VanBan, van_ban)?
            .and_then(|b| tep_cua(&b).find(|t| t.id == id))
            .ok_or_else(khong_thay)
    }

    /// Nội dung tệp trong bản đệm; `None` = chưa tải. Đánh dấu vừa dùng.
    pub fn doc_tep_dem(&mut self, van_ban: &str, id: &str) -> KetQua<Option<Vec<u8>>> {
        self.tim_tep(van_ban, id)?;
        let than = self
            .conn
            .query_row("SELECT than FROM tep_dem WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        if than.is_some() {
            self.conn.execute(
                "UPDATE tep_dem SET dung_luc = ?2 WHERE id = ?1",
                params![id, bay_gio()],
            )?;
        }
        Ok(than)
    }

    /// Cất nội dung vừa tải. Văn bản hoặc tệp không còn thấy (thu hồi trong lúc tải) ⇒ lỗi, KHÔNG cất; sai cỡ/băm ⇒ `attachment.corrupt`.
    pub fn luu_tep_dem(&mut self, van_ban: &str, id: &str, than: &[u8]) -> KetQua<()> {
        let t = self.tim_tep(van_ban, id)?;
        if i64::try_from(than.len()) != Ok(t.co) || sha256_hex(than) != t.sha256 {
            return Err(Loi::Kho(tmylink_core::Error::AttachmentCorrupt));
        }
        let tx = self.conn.transaction()?;
        ghi_dem(&tx, id, van_ban, than, TRAN_DEM)?;
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------ hàng chờ gửi

    /// Kiểm tệp rồi xếp vào hàng gửi; trả mã tệp. Trần văn bản tính cả tệp máy chủ đã nhận lẫn tệp đang chờ.
    pub fn them_tep_gui(&mut self, van_ban: &str, ten: &str, than: &[u8]) -> KetQua<String> {
        let (ten, loai) = validate(ten, than).map_err(loi_tep)?;
        let co = i64::try_from(than.len()).unwrap_or(i64::MAX);
        let b = self.doc(Kieu::VanBan, van_ban)?.ok_or_else(khong_thay)?;
        let (mut so, mut tong) = tep_cua(&b).fold((0_i64, 0_i64), |(n, s), t| (n + 1, s + t.co));
        let tx = self.conn.transaction()?;
        let (so_cho, tong_cho): (i64, i64) = tx.query_row(
            "SELECT count(*), coalesce(sum(co), 0) FROM tep_gui WHERE van_ban = ?1",
            [van_ban],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        so += so_cho;
        tong += tong_cho;
        if so >= i64::try_from(MAX_PER_DOCUMENT).unwrap_or(i64::MAX) {
            return Err(loi_tep(AttachmentError::TooMany));
        }
        if tong.saturating_add(co) > i64::try_from(MAX_DOCUMENT_BYTES).unwrap_or(i64::MAX) {
            return Err(loi_tep(AttachmentError::DocumentFull));
        }
        let hang: i64 = tx.query_row("SELECT coalesce(sum(co), 0) FROM tep_gui", [], |r| r.get(0))?;
        if hang.saturating_add(co) > TRAN_CHO_GUI {
            return Err(loi_tep(AttachmentError::QuotaExceeded));
        }
        let id = uuid_moi();
        tx.execute(
            "INSERT INTO tep_gui (id, van_ban, ten, mime, co, sha256, tao_luc, than) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, van_ban, ten, loai.mime, co, sha256_hex(than), bay_gio(), than],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// Tệp chờ gửi hoặc bị từ chối; `van_ban == None` ⇒ của mọi văn bản.
    pub fn ds_tep_gui(&self, van_ban: Option<&str>) -> KetQua<Vec<TepGui>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {COT_GUI} FROM tep_gui WHERE ?1 IS NULL OR van_ban = ?1 ORDER BY thu_tu"
        ))?;
        let ds = st.query_map([van_ban], doc_gui)?;
        Ok(ds.collect::<rusqlite::Result<_>>()?)
    }

    /// Tệp kế tiếp phải gửi, kèm nội dung.
    pub fn tep_gui_ke(&self) -> KetQua<Option<(TepGui, Vec<u8>)>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {COT_GUI}, than FROM tep_gui WHERE ma_loi IS NULL ORDER BY thu_tu LIMIT 1"),
                [],
                |r| Ok((doc_gui(r)?, r.get(7)?)),
            )
            .optional()?)
    }

    /// Máy chủ đã nhận tệp: áp văn bản kèm theo, chuyển nội dung sang bản đệm (người gửi mở lại không phải tải) - một giao dịch.
    pub fn xong_tep_gui(&mut self, id: &str, b: &BanGhi) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        ghi_neu_moi_hon(&tx, "ban_ghi", b)?;
        let cho: Option<(String, Vec<u8>)> = tx
            .query_row("SELECT van_ban, than FROM tep_gui WHERE id = ?1", [id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        if let Some((van_ban, than)) = cho {
            ghi_dem(&tx, id, &van_ban, &than, TRAN_DEM)?;
            tx.execute("DELETE FROM tep_gui WHERE id = ?1", [id])?;
        }
        don_mo_coi(&tx)?;
        tx.commit()?;
        Ok(())
    }

    /// Máy chủ từ chối hẳn: giữ tệp kèm mã lỗi để người dùng thử lại hoặc bỏ.
    pub fn tep_gui_loi(&mut self, id: &str, ma: &str) -> KetQua<()> {
        let ma = if la_ma(ma) { ma } else { "tu_choi" };
        self.conn
            .execute("UPDATE tep_gui SET ma_loi = ?2 WHERE id = ?1", [id, ma])?;
        Ok(())
    }

    /// Đưa tệp bị từ chối về hàng chờ. Trả `false` nếu không có tệp đó.
    pub fn thu_lai_tep_gui(&mut self, id: &str) -> KetQua<bool> {
        Ok(self.conn.execute(
            "UPDATE tep_gui SET ma_loi = NULL WHERE id = ?1 AND ma_loi IS NOT NULL",
            [id],
        )? > 0)
    }

    /// Bỏ một tệp khỏi hàng. Tệp đang trên đường gửi vẫn có thể được máy chủ nhận - khi đó nó hiện trong văn bản và xoá bằng lệnh `xoa_tep`.
    pub fn bo_tep_gui(&mut self, id: &str) -> KetQua<bool> {
        Ok(self.conn.execute("DELETE FROM tep_gui WHERE id = ?1", [id])? > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::thong_diep::{PhanTu, TrangAnhChup, TrangThayDoi};
    use serde_json::{Map, json};
    use tmylink_core::MemoryKeyProvider;

    const PDF: &[u8] = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n";

    fn vb(id: &str, version: i64, tep: &[(&str, &[u8])]) -> BanGhi {
        let tep: Vec<Value> = tep
            .iter()
            .map(|(i, d)| {
                json!({"id": i, "ten": "a.pdf", "mime": "application/pdf", "co": d.len(), "sha256": sha256_hex(d),
                       "nguoi_tai_len": "x", "tai_len_luc": 1})
            })
            .collect();
        let mut du_lieu = Map::new();
        du_lieu.insert("tep".into(), tep.into());
        BanGhi {
            kieu: Kieu::VanBan,
            id: id.into(),
            version,
            seq: version,
            du_lieu,
        }
    }

    fn mo(san: &[BanGhi]) -> (tempfile::TempDir, BanDem) {
        let d = tempfile::tempdir().unwrap();
        let mut b = BanDem::mo(
            &d.path().join("dv.db"),
            &MemoryKeyProvider::random().unwrap(),
            true,
        )
        .unwrap();
        b.ap_trang_anh(true, &anh(san)).unwrap();
        (d, b)
    }

    fn anh(san: &[BanGhi]) -> TrangAnhChup {
        TrangAnhChup {
            ban_ghi: san.to_vec(),
            seq: 1,
            trang_tiep: None,
        }
    }

    fn trang(p: PhanTu) -> TrangThayDoi {
        TrangThayDoi {
            thay_doi: vec![p],
            den: 9,
            con_nua: false,
        }
    }

    fn so_dong(b: &BanDem, bang: &str) -> i64 {
        b.conn
            .query_row(&format!("SELECT count(*) FROM {bang}"), [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn mat_quyen_hoac_xoa_tep_thi_noi_dung_roi_may_ngay() {
        let (v, t) = (uuid_moi(), uuid_moi());
        let ban = vb(&v, 1, &[(&t, PDF)]);
        let thu_hoi = trang(PhanTu::ThuHoi {
            kieu: Kieu::VanBan,
            id: v.clone(),
            seq: 2,
        });
        // Bốn đường mất tệp: thu hồi văn bản, tệp bị xoá, ảnh chụp mới không còn, kết quả lệnh xoá.
        let cach: [&dyn Fn(&mut BanDem); 4] = [
            &|b| {
                b.ap_trang(&thu_hoi).unwrap();
            },
            &|b| {
                b.ap_trang(&trang(PhanTu::BanGhi(vb(&v, 2, &[])))).unwrap();
            },
            &|b| {
                b.ap_trang_anh(true, &anh(&[])).unwrap();
            },
            &|b| {
                b.ap_ban_ghi(&vb(&v, 2, &[])).unwrap();
            },
        ];
        for f in cach {
            let (_d, mut b) = mo(std::slice::from_ref(&ban));
            b.luu_tep_dem(&v, &t, PDF).unwrap();
            assert!(b.tep_van_ban(&v).unwrap()[0].da_tai);
            assert_eq!(b.doc_tep_dem(&v, &t).unwrap().as_deref(), Some(PDF));
            f(&mut b);
            assert_eq!(so_dong(&b, "tep_dem"), 0);
            assert!(b.doc_tep_dem(&v, &t).is_err());
        }
        let (_d, mut b) = mo(&[ban]);
        b.them_tep_gui(&v, "b.pdf", PDF).unwrap();
        b.luu_tep_dem(&v, &t, PDF).unwrap();
        b.ap_trang(&thu_hoi).unwrap();
        assert_eq!(so_dong(&b, "tep_gui"), 0);
        // Thu hồi thiết bị xoá cả hai bảng.
        let (_d, mut b) = mo(&[vb(&v, 1, &[(&t, PDF)])]);
        b.them_tep_gui(&v, "b.pdf", PDF).unwrap();
        b.luu_tep_dem(&v, &t, PDF).unwrap();
        b.xoa_sach().unwrap();
        assert_eq!(so_dong(&b, "tep_gui") + so_dong(&b, "tep_dem"), 0);
    }

    #[test]
    fn chi_cat_noi_dung_dung_bam_va_con_thay() {
        let (v, t) = (uuid_moi(), uuid_moi());
        let (_d, mut b) = mo(&[vb(&v, 1, &[(&t, PDF)])]);
        let mut sai = PDF.to_vec();
        sai[10] ^= 1;
        assert_eq!(
            b.luu_tep_dem(&v, &t, &sai).unwrap_err().ma(),
            "attachment.corrupt"
        );
        assert_eq!(
            b.luu_tep_dem(&v, &t, &PDF[1..]).unwrap_err().ma(),
            "attachment.corrupt"
        );
        assert_eq!(
            b.luu_tep_dem(&v, &uuid_moi(), PDF).unwrap_err().ma(),
            "attachment.not_found"
        );
        assert_eq!(
            b.luu_tep_dem(&uuid_moi(), &t, PDF).unwrap_err().ma(),
            "attachment.not_found"
        );
        assert_eq!(b.doc_tep_dem(&v, &t).unwrap(), None);
    }

    #[test]
    fn hang_gui_kiem_loai_tran_va_vong_doi() {
        let v = uuid_moi();
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        assert_eq!(
            b.them_tep_gui(&v, "a.exe", PDF).unwrap_err().ma(),
            "attachment.bad_type"
        );
        assert_eq!(
            b.them_tep_gui(&v, "TỐI MẬT.pdf", PDF).unwrap_err().ma(),
            "attachment.confidential"
        );
        assert_eq!(
            b.them_tep_gui(&uuid_moi(), "a.pdf", PDF).unwrap_err().ma(),
            "attachment.not_found"
        );
        let mot = b.them_tep_gui(&v, "một.pdf", PDF).unwrap();
        let hai = b.them_tep_gui(&v, "hai.pdf", PDF).unwrap();
        assert_eq!(b.tep_gui_ke().unwrap().unwrap().0.id, mot);
        // Bị từ chối hẳn ⇒ không chặn tệp sau; thử lại ⇒ về đúng chỗ cũ.
        b.tep_gui_loi(&mot, "vuot_tran_tep").unwrap();
        assert_eq!(b.tep_gui_ke().unwrap().unwrap().0.id, hai);
        assert_eq!(
            b.ds_tep_gui(Some(&v)).unwrap()[0].ma_loi.as_deref(),
            Some("vuot_tran_tep")
        );
        assert!(b.thu_lai_tep_gui(&mot).unwrap());
        assert!(!b.thu_lai_tep_gui(&mot).unwrap());
        // Nhận xong ⇒ rời hàng, mở được ngay không cần tải.
        b.xong_tep_gui(&mot, &vb(&v, 2, &[(&mot, PDF)])).unwrap();
        assert_eq!(b.ds_tep_gui(None).unwrap().len(), 1);
        assert_eq!(b.doc_tep_dem(&v, &mot).unwrap().as_deref(), Some(PDF));
        assert!(b.bo_tep_gui(&hai).unwrap());
        assert!(b.tep_gui_ke().unwrap().is_none());
        for _ in 0..19 {
            b.them_tep_gui(&v, "a.pdf", PDF).unwrap();
        }
        assert_eq!(
            b.them_tep_gui(&v, "a.pdf", PDF).unwrap_err().ma(),
            "attachment.too_many"
        );
    }

    #[test]
    fn ban_dem_bo_tep_lau_chua_mo() {
        let (_d, b) = mo(&[]);
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            b.conn
                .execute(
                    "INSERT INTO tep_dem (id, van_ban, co, dung_luc, than) VALUES (?1, 'v', 10, ?2, x'00')",
                    params![id, i64::try_from(i).unwrap()],
                )
                .unwrap();
        }
        // `a` cũ nhất nhưng vừa ghi ⇒ giữ; còn chỗ cho một tệp nữa ⇒ giữ `c`.
        cat_dem(&b.conn, 20, "a").unwrap();
        let con: Vec<String> = b
            .conn
            .prepare("SELECT id FROM tep_dem ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(con, ["a", "c"]);
        // Một tệp lớn hơn cả trần vẫn mở được.
        cat_dem(&b.conn, 5, "c").unwrap();
        assert_eq!(so_dong(&b, "tep_dem"), 1);
    }

    #[test]
    fn muc_tep_tu_may_chu_sai_khuon_bi_bo_qua_va_ten_duoc_lam_sach() {
        let v = uuid_moi();
        let t = uuid_moi();
        let mut b = vb(&v, 1, &[(&t, PDF)]);
        let tot = b.du_lieu["tep"][0].clone();
        let doc = |k: &str, gt: Value| {
            let mut x = tot.clone();
            x[k] = gt;
            x
        };
        let ds = vec![
            doc("ten", json!("..\\..\\Startup\\a.pdf")),
            doc("id", json!("khong-phai-ma")),
            doc("co", json!(-1)),
            doc("co", json!(1_i64 << 40)),
            doc("sha256", json!("AB")),
            doc("ten", json!("..")),
            json!(5),
        ];
        b.du_lieu.insert("tep".into(), ds.into());
        let (_d, bd) = mo(&[b]);
        let ra = bd.tep_van_ban(&v).unwrap();
        assert_eq!(ra.len(), 1);
        assert_eq!(ra[0].ten, "a.pdf");
    }
}
