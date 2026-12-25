//! Tệp đính kèm trong bản đệm chế độ Đơn vị (TT6, dong-bo.md mục 6): hàng tệp chờ gửi và nội dung tệp đã tải về, đều nằm trong kho mã hoá.
//!
//! Bất biến:
//! - Mất quyền thấy văn bản, tệp bị xoá ⇒ nội dung rời máy trong CÙNG giao dịch áp thay đổi đó ([`khop_tep`]).
//! - Nội dung chỉ vào bản đệm khi đúng cỡ và băm SHA-256 mà văn bản khai.
//! - Tệp chờ gửi đã qua bộ kiểm ADR-0017 trước khi vào hàng (máy chủ kiểm lại bằng cùng bộ kiểm).

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use tmylink_core::attachment::{
    AttachmentError, MAX_DOCUMENT_BYTES, MAX_FILE_BYTES, MAX_PER_DOCUMENT, sanitize_name, sha256_hex,
    validate,
};

use crate::ban_dem::{BanDem, bay_gio, ghi_neu_moi_hon, meta_get};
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

/// Nội dung tệp kèm băm. Dựng NGOÀI khoá bản đệm: băm và kiểm 30 MiB không được chặn đồng bộ và giao diện.
#[derive(Debug)]
pub struct NoiDung<'a> {
    than: &'a [u8],
    sha256: String,
}

impl<'a> NoiDung<'a> {
    /// Tính băm.
    #[must_use]
    pub fn moi(than: &'a [u8]) -> Self {
        Self {
            than,
            sha256: sha256_hex(than),
        }
    }
}

/// Tệp người dùng chọn, đã qua bộ kiểm ADR-0017.
#[derive(Debug)]
pub struct TepMoi<'a> {
    ten: String,
    mime: &'static str,
    noi_dung: NoiDung<'a>,
}

impl<'a> TepMoi<'a> {
    /// Kiểm tên, loại, cỡ, nội dung.
    pub fn kiem(ten: &str, than: &'a [u8]) -> KetQua<Self> {
        let (ten, loai) = validate(ten, than).map_err(loi_tep)?;
        Ok(Self {
            ten,
            mime: loai.mime,
            noi_dung: NoiDung::moi(than),
        })
    }
}

/// Kiểm loại + nội dung của tệp tải về trước khi giao cho app (cùng bộ kiểm lúc đính kèm).
pub(crate) fn kiem_mo(ten: &str, than: &[u8]) -> KetQua<()> {
    validate(ten, than).map(|_| ()).map_err(loi_tep)
}

/// Khớp nội dung tệp với `tep[]` của văn bản: gọi trong giao dịch áp thay đổi. Trả số tệp chờ gửi bị bỏ vì mất văn bản.
/// - Tệp chờ gửi mà văn bản đã khai (mất trả lời của lần gửi trước) ⇒ coi là gửi xong, không gửi lại.
/// - Nội dung không văn bản nào còn khai (đúng văn bản, mã, băm), tệp chờ gửi của văn bản không còn thấy ⇒ xoá. Riêng tệp chờ gửi của văn bản đang
///   chờ khôi phục (người dùng vừa hoàn tác) được giữ: bản trong hàng có thể là bản duy nhất.
pub(crate) fn khop_tep(tx: &Connection) -> KetQua<usize> {
    const DA_KHAI: &str = "EXISTS (SELECT 1 FROM ban_ghi b, json_each(b.du_lieu, '$.tep') j
        WHERE b.kieu = 'van_ban' AND b.id = t.van_ban AND CASE WHEN j.type = 'object' THEN json_extract(j.value, '$.id') = t.id AND json_extract(j.value, '$.sha256') = t.sha256 END)";
    // `CASE`: phần tử không phải đối tượng (máy chủ sai khuôn) bị bỏ qua, không thành lỗi SQL làm dừng đồng bộ.
    let chuyen = tx.execute(
        &format!(
            "INSERT OR REPLACE INTO tep_dem (id, van_ban, co, sha256, dung_luc, than)
             SELECT id, van_ban, co, sha256, ?1, than FROM tep_gui t WHERE {DA_KHAI}"
        ),
        [bay_gio()],
    )?;
    tx.execute(&format!("DELETE FROM tep_gui AS t WHERE {DA_KHAI}"), [])?;
    tx.execute(&format!("DELETE FROM tep_dem AS t WHERE NOT {DA_KHAI}"), [])?;
    if chuyen > 0 {
        cat_dem(tx, TRAN_DEM, "")?;
    }
    Ok(tx.execute(
        "DELETE FROM tep_gui WHERE NOT EXISTS (SELECT 1 FROM ban_ghi b WHERE b.kieu = 'van_ban' AND b.id = tep_gui.van_ban)
         AND NOT EXISTS (SELECT 1 FROM lenh_cho l WHERE l.loai = 'khoi_phuc_van_ban' AND l.id = tep_gui.van_ban)",
        [],
    )?)
}

/// Áp bản ghi trong TRẢ LỜI một yêu cầu. Bản đệm không có bản ghi mà con trỏ đã qua `seq` của nó ⇒ đã bị thu hồi trước khi trả lời tới: bỏ qua,
/// vì máy chủ không gửi lại thu hồi.
pub(crate) fn ghi_neu_con(tx: &rusqlite::Transaction<'_>, b: &BanGhi) -> KetQua<bool> {
    let con = tx
        .prepare_cached("SELECT 1 FROM ban_ghi WHERE kieu = ?1 AND id = ?2")?
        .exists([b.kieu.ten(), &b.id])?;
    let moi = || {
        Ok::<_, Loi>(
            meta_get(tx, "con_tro")?
                .and_then(|s| s.parse().ok())
                .is_none_or(|c: i64| b.seq > c),
        )
    };
    Ok((con || moi()?) && ghi_neu_moi_hon(tx, "ban_ghi", b)?)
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
        let mut st = self
            .conn
            .prepare("SELECT 1 FROM tep_dem WHERE id = ?1 AND van_ban = ?2 AND sha256 = ?3")?;
        tep_cua(&b)
            .map(|mut t| {
                t.da_tai = st.exists([t.id.as_str(), van_ban, &t.sha256])?;
                Ok(t)
            })
            .collect()
    }

    fn tim_tep(&self, van_ban: &str, id: &str) -> KetQua<Tep> {
        self.doc(Kieu::VanBan, van_ban)?
            .and_then(|b| tep_cua(&b).find(|t| t.id == id))
            .ok_or_else(khong_thay)
    }

    /// Tên tệp văn bản đang khai.
    pub(crate) fn ten_tep(&self, van_ban: &str, id: &str) -> KetQua<String> {
        Ok(self.tim_tep(van_ban, id)?.ten)
    }

    /// Nội dung tệp trong bản đệm; `None` = chưa tải. Đánh dấu vừa dùng.
    pub fn doc_tep_dem(&mut self, van_ban: &str, id: &str) -> KetQua<Option<Vec<u8>>> {
        let t = self.tim_tep(van_ban, id)?;
        let than = self
            .conn
            .query_row(
                "SELECT than FROM tep_dem WHERE id = ?1 AND van_ban = ?2 AND sha256 = ?3",
                [id, van_ban, &t.sha256],
                |r| r.get(0),
            )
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
    pub fn luu_tep_dem(&mut self, van_ban: &str, id: &str, nd: &NoiDung<'_>) -> KetQua<()> {
        let t = self.tim_tep(van_ban, id)?;
        if i64::try_from(nd.than.len()) != Ok(t.co) || nd.sha256 != t.sha256 {
            return Err(Loi::Kho(tmylink_core::Error::AttachmentCorrupt));
        }
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO tep_dem (id, van_ban, co, sha256, dung_luc, than) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, van_ban, t.co, t.sha256, bay_gio(), nd.than],
        )?;
        cat_dem(&tx, TRAN_DEM, id)?;
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------ hàng chờ gửi

    /// Xếp tệp đã kiểm vào hàng gửi; trả mã tệp. Trần văn bản tính cả tệp máy chủ đã nhận lẫn tệp đang chờ.
    pub fn them_tep_gui(&mut self, van_ban: &str, t: &TepMoi<'_>) -> KetQua<String> {
        let nd = &t.noi_dung;
        let co = i64::try_from(nd.than.len()).unwrap_or(i64::MAX);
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
            params![id, van_ban, t.ten, t.mime, co, nd.sha256, bay_gio(), nd.than],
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

    /// Tệp kế tiếp phải gửi, kèm nội dung. Văn bản đang ở thùng rác chờ khôi phục ⇒ chưa gửi tệp của nó.
    pub fn tep_gui_ke(&self) -> KetQua<Option<(TepGui, Vec<u8>)>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {COT_GUI}, than FROM tep_gui WHERE ma_loi IS NULL
                     AND EXISTS (SELECT 1 FROM ban_ghi b WHERE b.kieu = 'van_ban' AND b.id = tep_gui.van_ban)
                     ORDER BY lan_hong / 3, thu_tu LIMIT 1"
                ),
                [],
                |r| Ok((doc_gui(r)?, r.get(7)?)),
            )
            .optional()?)
    }

    /// Máy chủ đã nhận tệp: áp văn bản kèm theo, chuyển nội dung sang bản đệm (người gửi mở lại không phải tải) - một giao dịch.
    pub fn xong_tep_gui(&mut self, id: &str, b: &BanGhi) -> KetQua<()> {
        let tx = self.conn.transaction()?;
        ghi_neu_con(&tx, b)?;
        khop_tep(&tx)?;
        // Bản đệm đang giữ bản MỚI hơn không còn tệp (vừa bị xoá) ⇒ vẫn là đã gửi xong.
        tx.execute("DELETE FROM tep_gui WHERE id = ?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    /// Máy chủ lỗi với riêng tệp này (5xx, trả lời không đọc được): cứ 3 lần thì nhường các tệp sau.
    /// Trả số lần hỏng (0 = tệp không còn trong hàng).
    pub fn tep_gui_hong(&mut self, id: &str) -> KetQua<u32> {
        Ok(self
            .conn
            .query_row(
                "UPDATE tep_gui SET lan_hong = lan_hong + 1 WHERE id = ?1 RETURNING lan_hong",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0))
    }

    /// Máy chủ từ chối hẳn: giữ tệp kèm mã lỗi để người dùng thử lại hoặc bỏ. `false` = tệp không còn trong hàng (WebSocket đã báo nhận).
    pub fn tep_gui_loi(&mut self, id: &str, ma: &str) -> KetQua<bool> {
        let ma = if la_ma(ma) { ma } else { "tu_choi" };
        Ok(self
            .conn
            .execute("UPDATE tep_gui SET ma_loi = ?2 WHERE id = ?1", [id, ma])?
            > 0)
    }

    /// Đưa tệp bị từ chối về hàng chờ. `du_lieu_sai` = mã tệp đã dùng (vd. máy chủ nhận rồi người khác xoá) ⇒ đổi mã mới. Trả `false` nếu không
    /// có tệp đó.
    pub fn thu_lai_tep_gui(&mut self, id: &str) -> KetQua<bool> {
        Ok(self.conn.execute(
            "UPDATE tep_gui SET id = CASE ma_loi WHEN 'du_lieu_sai' THEN ?2 ELSE id END, ma_loi = NULL, lan_hong = 0
             WHERE id = ?1 AND ma_loi IS NOT NULL",
            [id, &uuid_moi()],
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
    use crate::thong_diep::{KetQuaLenh, LoaiKetQua, PhanTu, TrangAnhChup, TrangThayDoi};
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

    fn them(b: &mut BanDem, van_ban: &str, ten: &str) -> KetQua<String> {
        b.them_tep_gui(van_ban, &TepMoi::kiem(ten, PDF)?)
    }

    fn so_dong(b: &BanDem, bang: &str) -> i64 {
        b.conn
            .query_row(&format!("SELECT count(*) FROM {bang}"), [], |r| r.get(0))
            .unwrap()
    }

    /// Xoá rồi hoàn tác khi tệp chưa gửi: tệp không mất, không gửi lúc văn bản ở thùng rác, gửi tiếp khi văn bản về. Khôi phục bị từ chối ⇒ bỏ tệp.
    #[test]
    fn xoa_roi_hoan_tac_giu_tep_chua_gui() {
        for duoc in [true, false] {
            let v = uuid_moi();
            let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
            let t = them(&mut b, &v, "a.pdf").unwrap();
            for loai in ["xoa_van_ban", "khoi_phuc_van_ban"] {
                b.them_lenh(loai, Some(&v), Some(1), Map::new()).unwrap();
            }
            let kq = |lo: &[crate::thong_diep::Lenh], ket_qua, ban_ghi| KetQuaLenh {
                khoa: lo[0].khoa.clone(),
                ket_qua,
                ma_loi: None,
                seq: Some(20),
                ban_ghi,
            };
            let lo = b.lay_lo(100).unwrap();
            assert_eq!(
                b.xu_ly_ket_qua(&lo, &[kq(&lo, LoaiKetQua::Ap, None)])
                    .unwrap()
                    .tep_bo,
                0
            );
            // `thu_hoi` của chính lần xoá tới sau cũng không được làm mất tệp.
            b.ap_trang(&trang(PhanTu::ThuHoi {
                kieu: Kieu::VanBan,
                id: v.clone(),
                seq: 2,
            }))
            .unwrap();
            assert!(b.doc(Kieu::VanBan, &v).unwrap().is_none());
            assert_eq!(so_dong(&b, "tep_gui"), 1);
            assert!(b.tep_gui_ke().unwrap().is_none());
            let lo = b.lay_lo(100).unwrap();
            assert_eq!(lo[0].loai, "khoi_phuc_van_ban");
            if duoc {
                let mut ve = vb(&v, 3, &[]);
                ve.seq = 20;
                assert_eq!(
                    b.xu_ly_ket_qua(&lo, &[kq(&lo, LoaiKetQua::Ap, Some(ve))])
                        .unwrap()
                        .tep_bo,
                    0
                );
                assert_eq!(b.tep_gui_ke().unwrap().unwrap().0.id, t);
                // `thu_hoi` của lần xoá tới SAU khi văn bản đã về: thông điệp cũ. Mất quyền thật (`seq` mới hơn) thì vẫn xoá ngay.
                for (seq, con) in [(19, 1), (21, 0)] {
                    b.ap_trang(&trang(PhanTu::ThuHoi {
                        kieu: Kieu::VanBan,
                        id: v.clone(),
                        seq,
                    }))
                    .unwrap();
                    assert_eq!(b.doc(Kieu::VanBan, &v).unwrap().is_some(), con == 1);
                    assert_eq!(so_dong(&b, "tep_gui"), con);
                }
            } else {
                assert_eq!(
                    b.xu_ly_ket_qua(&lo, &[kq(&lo, LoaiKetQua::TuChoi, None)])
                        .unwrap()
                        .tep_bo,
                    1
                );
                assert_eq!(so_dong(&b, "tep_gui"), 0);
            }
        }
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
        // Mọi đường mất tệp: thu hồi văn bản, tệp bị xoá, ảnh chụp mới không còn, bản ghi lẻ, kết quả lệnh `xoa_tep`.
        let cach: [&dyn Fn(&mut BanDem); 6] = [
            &|b| {
                b.ap_trang(&thu_hoi).unwrap();
            },
            &|b| {
                b.ap_trang(&trang(PhanTu::BanGhi(vb(&v, 2, &[])))).unwrap();
            },
            &|b| {
                let xoa = PhanTu::Xoa {
                    kieu: Kieu::VanBan,
                    id: v.clone(),
                    seq: 2,
                };
                b.ap_trang(&trang(xoa)).unwrap();
            },
            &|b| {
                b.ap_trang_anh(true, &anh(&[])).unwrap();
            },
            &|b| {
                b.ap_ban_ghi(&vb(&v, 2, &[])).unwrap();
            },
            &|b| {
                b.them_lenh("xoa_tep", Some(&t), None, Map::new()).unwrap();
                ket_qua_lenh(b, vb(&v, 2, &[]));
            },
        ];
        for f in cach {
            let (_d, mut b) = mo(std::slice::from_ref(&ban));
            b.luu_tep_dem(&v, &t, &NoiDung::moi(PDF)).unwrap();
            assert!(b.tep_van_ban(&v).unwrap()[0].da_tai);
            assert_eq!(b.doc_tep_dem(&v, &t).unwrap().as_deref(), Some(PDF));
            f(&mut b);
            assert_eq!(so_dong(&b, "tep_dem"), 0);
            assert!(b.doc_tep_dem(&v, &t).is_err());
        }
        let (_d, mut b) = mo(&[ban]);
        them(&mut b, &v, "b.pdf").unwrap();
        b.luu_tep_dem(&v, &t, &NoiDung::moi(PDF)).unwrap();
        b.ap_trang(&thu_hoi).unwrap();
        assert_eq!(so_dong(&b, "tep_gui"), 0);
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        them(&mut b, &v, "b.pdf").unwrap();
        b.ap_trang_anh(true, &anh(&[])).unwrap();
        assert_eq!(
            (b.lay_tep_bo(), b.lay_tep_bo()),
            (1, 0),
            "ảnh chụp cũng phải báo tệp bị bỏ"
        );
        // Thu hồi thiết bị xoá cả hai bảng.
        let (_d, mut b) = mo(&[vb(&v, 1, &[(&t, PDF)])]);
        them(&mut b, &v, "b.pdf").unwrap();
        b.luu_tep_dem(&v, &t, &NoiDung::moi(PDF)).unwrap();
        b.xoa_sach().unwrap();
        assert_eq!(so_dong(&b, "tep_gui") + so_dong(&b, "tep_dem"), 0);
    }

    /// Trả lời `ap` cho lệnh đầu hàng, kèm bản ghi.
    fn ket_qua_lenh(b: &mut BanDem, bg: BanGhi) {
        let lo = b.lay_lo(1).unwrap();
        let kq = KetQuaLenh {
            khoa: lo[0].khoa.clone(),
            ket_qua: LoaiKetQua::Ap,
            ma_loi: None,
            seq: Some(3),
            ban_ghi: Some(bg),
        };
        b.xu_ly_ket_qua(&lo, &[kq]).unwrap();
    }

    #[test]
    fn tra_loi_toi_sau_thu_hoi_khong_dua_van_ban_tro_lai() {
        let v = uuid_moi();
        let thu_hoi = trang(PhanTu::ThuHoi {
            kieu: Kieu::VanBan,
            id: v.clone(),
            seq: 3,
        });
        // Trả lời gửi tệp.
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        let t = them(&mut b, &v, "a.pdf").unwrap();
        assert_eq!(
            b.ap_trang(&thu_hoi).unwrap().tep_bo,
            1,
            "phải báo có tệp chưa gửi bị bỏ"
        );
        b.xong_tep_gui(&t, &vb(&v, 2, &[(&t, PDF)])).unwrap();
        assert!(b.doc(Kieu::VanBan, &v).unwrap().is_none());
        assert_eq!(so_dong(&b, "tep_dem"), 0);
        // Trả lời lệnh thường.
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        b.them_lenh("cap_nhat_tien_do", Some(&v), Some(1), Map::new())
            .unwrap();
        b.ap_trang(&thu_hoi).unwrap();
        ket_qua_lenh(&mut b, vb(&v, 2, &[]));
        assert!(b.doc(Kieu::VanBan, &v).unwrap().is_none());
        // Tạo mới cũng vậy: con trỏ (9) đã qua `seq` của trả lời ⇒ đã thấy rồi bị thu hồi.
        b.them_lenh("tao_van_ban", Some(&v), None, Map::new()).unwrap();
        let mut moi = vb(&v, 1, &[]);
        moi.seq = 9;
        ket_qua_lenh(&mut b, moi.clone());
        assert!(b.doc(Kieu::VanBan, &v).unwrap().is_none());
        // Con trỏ chưa tới: văn bản vừa tạo, phải áp.
        b.them_lenh("tao_van_ban", Some(&v), None, Map::new()).unwrap();
        moi.seq = 10;
        ket_qua_lenh(&mut b, moi);
        assert!(b.doc(Kieu::VanBan, &v).unwrap().is_some());
    }

    #[test]
    fn tep_sai_khuon_khong_lam_hong_giao_dich() {
        let (v, t) = (uuid_moi(), uuid_moi());
        for (i, sai) in [json!(["abc", 1, null, ["x"]]), json!("abc"), json!({"a": "x"})]
            .into_iter()
            .enumerate()
        {
            let (_d, mut b) = mo(&[vb(&v, 1, &[(&t, PDF)])]);
            b.luu_tep_dem(&v, &t, &NoiDung::moi(PDF)).unwrap();
            them(&mut b, &v, "b.pdf").unwrap();
            let mut moi = vb(&v, 2, &[]);
            moi.du_lieu.insert("tep".into(), sai);
            b.ap_trang(&trang(PhanTu::BanGhi(moi))).unwrap();
            assert_eq!(b.doc(Kieu::VanBan, &v).unwrap().unwrap().version, 2, "khuôn {i}");
            assert_eq!((so_dong(&b, "tep_dem"), so_dong(&b, "tep_gui")), (0, 1));
        }
    }

    /// Tệp rời hàng gửi sang bản đệm (qua WebSocket hoặc qua trả lời) thì bản đệm vẫn trong trần.
    #[test]
    fn gui_xong_van_giu_tran_ban_dem() {
        let (v, cu) = (uuid_moi(), uuid_moi());
        for qua_ws in [true, false] {
            let (_d, mut b) = mo(&[vb(&v, 1, &[(&cu, PDF)])]);
            b.luu_tep_dem(&v, &cu, &NoiDung::moi(PDF)).unwrap();
            b.conn
                .execute("UPDATE tep_dem SET co = ?1, dung_luc = 1", [TRAN_DEM])
                .unwrap();
            let t = them(&mut b, &v, "a.pdf").unwrap();
            let moi = vb(&v, 2, &[(&cu, PDF), (&t, PDF)]);
            if qua_ws {
                b.ap_trang(&trang(PhanTu::BanGhi(moi))).unwrap();
                assert!(
                    !b.tep_gui_loi(&t, "du_lieu_sai").unwrap(),
                    "đã rời hàng ⇒ không báo từ chối"
                );
            } else {
                b.xong_tep_gui(&t, &moi).unwrap();
            }
            assert_eq!(so_dong(&b, "tep_dem"), 1);
            assert!(b.doc_tep_dem(&v, &t).unwrap().is_some());
        }
    }

    #[test]
    fn van_ban_da_khai_tep_dang_cho_thi_khong_gui_lai() {
        let v = uuid_moi();
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        let t = them(&mut b, &v, "a.pdf").unwrap();
        b.ap_trang(&trang(PhanTu::BanGhi(vb(&v, 2, &[(&t, PDF)]))))
            .unwrap();
        assert!(b.tep_gui_ke().unwrap().is_none());
        assert_eq!(b.doc_tep_dem(&v, &t).unwrap().as_deref(), Some(PDF));
        // Tệp gửi xong nhưng bản đệm đã có bản mới hơn không còn tệp ⇒ rời hàng, không gửi mãi.
        let t = them(&mut b, &v, "b.pdf").unwrap();
        b.ap_trang(&trang(PhanTu::BanGhi(vb(&v, 9, &[])))).unwrap();
        b.xong_tep_gui(&t, &vb(&v, 8, &[(&t, PDF)])).unwrap();
        assert_eq!(so_dong(&b, "tep_gui") + so_dong(&b, "tep_dem"), 0);
    }

    #[test]
    fn hang_gui_nhuong_tep_hong_va_doi_ma_khi_ma_da_dung() {
        let v = uuid_moi();
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        let mot = them(&mut b, &v, "a.pdf").unwrap();
        let hai = them(&mut b, &v, "b.pdf").unwrap();
        let ke = |b: &BanDem| b.tep_gui_ke().unwrap().unwrap().0.id;
        for _ in 0..3 {
            assert_eq!(ke(&b), mot);
            b.tep_gui_hong(&mot).unwrap();
        }
        assert_eq!(ke(&b), hai);
        b.tep_gui_loi(&hai, "vuot_tran_tep").unwrap();
        assert!(b.thu_lai_tep_gui(&hai).unwrap());
        assert_eq!(ke(&b), hai, "lỗi khác: giữ mã");
        b.tep_gui_loi(&hai, "du_lieu_sai").unwrap();
        assert!(b.thu_lai_tep_gui(&hai).unwrap());
        assert!(![&mot, &hai].contains(&&ke(&b)), "mã đã dùng: đổi mã mới");
    }

    #[test]
    fn hai_van_ban_khai_cung_ma_tep_khong_lan_noi_dung() {
        let (v1, v2, t) = (uuid_moi(), uuid_moi(), uuid_moi());
        let khac = [PDF, b" "].concat();
        let (_d, mut b) = mo(&[vb(&v1, 1, &[(&t, PDF)]), vb(&v2, 1, &[(&t, &khac)])]);
        b.luu_tep_dem(&v1, &t, &NoiDung::moi(PDF)).unwrap();
        assert!(!b.tep_van_ban(&v2).unwrap()[0].da_tai);
        assert_eq!(b.doc_tep_dem(&v2, &t).unwrap(), None);
        // Cùng văn bản mà băm đổi ⇒ bản cũ bị bỏ.
        b.ap_trang(&trang(PhanTu::BanGhi(vb(&v1, 2, &[(&t, &khac)]))))
            .unwrap();
        assert_eq!(so_dong(&b, "tep_dem"), 0);
    }

    #[test]
    fn chi_cat_noi_dung_dung_bam_va_con_thay() {
        let (v, t) = (uuid_moi(), uuid_moi());
        let (_d, mut b) = mo(&[vb(&v, 1, &[(&t, PDF)])]);
        let mut sai = PDF.to_vec();
        sai[10] ^= 1;
        assert_eq!(
            b.luu_tep_dem(&v, &t, &NoiDung::moi(&sai)).unwrap_err().ma(),
            "attachment.corrupt"
        );
        assert_eq!(
            b.luu_tep_dem(&v, &t, &NoiDung::moi(&PDF[1..])).unwrap_err().ma(),
            "attachment.corrupt"
        );
        assert_eq!(
            b.luu_tep_dem(&v, &uuid_moi(), &NoiDung::moi(PDF))
                .unwrap_err()
                .ma(),
            "attachment.not_found"
        );
        assert_eq!(
            b.luu_tep_dem(&uuid_moi(), &t, &NoiDung::moi(PDF))
                .unwrap_err()
                .ma(),
            "attachment.not_found"
        );
        assert_eq!(b.doc_tep_dem(&v, &t).unwrap(), None);
    }

    #[test]
    fn hang_gui_kiem_loai_tran_va_vong_doi() {
        let v = uuid_moi();
        let (_d, mut b) = mo(&[vb(&v, 1, &[])]);
        assert_eq!(them(&mut b, &v, "a.exe").unwrap_err().ma(), "attachment.bad_type");
        assert_eq!(
            them(&mut b, &v, "TỐI MẬT.pdf").unwrap_err().ma(),
            "attachment.confidential"
        );
        assert_eq!(
            them(&mut b, &uuid_moi(), "a.pdf").unwrap_err().ma(),
            "attachment.not_found"
        );
        let mot = them(&mut b, &v, "một.pdf").unwrap();
        let hai = them(&mut b, &v, "hai.pdf").unwrap();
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
            them(&mut b, &v, "a.pdf").unwrap();
        }
        assert_eq!(them(&mut b, &v, "a.pdf").unwrap_err().ma(), "attachment.too_many");
    }

    #[test]
    fn ban_dem_bo_tep_lau_chua_mo() {
        let (_d, b) = mo(&[]);
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            b.conn
                .execute(
                    "INSERT INTO tep_dem (id, van_ban, co, sha256, dung_luc, than) VALUES (?1, 'v', 10, '', ?2, x'00')",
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
