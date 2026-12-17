//! Bản tốt cuối của Danh bạ trên đĩa + luật chống hạ phiên bản theo TỪNG khoá (ADR-0019 mục 2.4 điểm 2-4).
//!
//! Hai tệp trong `<dir>`: `danhba.bin` (đúng byte bản phát đã nhận, kiểm lại chữ ký mỗi lần đọc) và `danhba.state.json` (mức cao
//! nhất đã nhận của từng khoá, cờ "khoá chính đã bị thay"). Tệp trạng thái không ký, nên mỗi lần dùng nó được GỘP với chính
//! `danhba.bin`: xoá/sửa lùi tệp trạng thái không làm số lùi dưới bản đang giữ và không bỏ được cờ thu hồi nếu bản đang giữ ký bằng
//! khoá dự phòng. Ghi `danhba.bin` trước, trạng thái sau (mất điện giữa chừng ⇒ lần sau gộp lại đúng).
//!
//! Mọi chuỗi đọc-kiểm-ghi nằm trong khoá loại trừ (`Mutex` trong tiến trình + khoá tệp `danhba.lock` giữa các tiến trình): hai lượt chạy
//! đồng thời không ghi đè cờ thu hồi hay làm lùi số của nhau.
//!
//! Không để trong kho SQLCipher vì cùng lý do với bản kê (`integrity::cache`): dữ liệu công khai có chữ ký, phải đọc được khi kho khoá.
//! Mục riêng của người dùng (ghim, liên kết tự thêm, cờ giám sát) KHÔNG ở đây mà ở kho trên máy (QT4 mục 3).

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use md5::Md5;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::content::{Directory, parse};
use super::{MAX_JSON_BYTES, Rejected, SIGNATURE_BYTES, verify};
use crate::integrity::keys::PinnedKey;

const BIN: &str = "danhba.bin";
const STATE: &str = "danhba.state.json";
const LOCK: &str = "danhba.lock";
const MAX_STATE_BYTES: usize = 64 * 1024;
/// Trần một tệp bản phát (chữ ký + JSON).
pub const MAX_FILE_BYTES: usize = SIGNATURE_BYTES + MAX_JSON_BYTES;

/// Cặp khoá ghim của Danh bạ: đang dùng + dự phòng (khoá riêng dự phòng cất ngoại tuyến, không ở máy chủ).
#[derive(Debug, Clone, Copy)]
pub struct KeyRing {
    /// Khoá Worker ký đang dùng.
    pub primary: PinnedKey,
    /// Khoá dự phòng; nhận một bản hợp lệ ký bằng nó ⇒ từ chối vĩnh viễn [`KeyRing::primary`].
    pub backup: Option<PinnedKey>,
}

impl KeyRing {
    fn allowed(&self, primary_revoked: bool) -> Vec<PinnedKey> {
        let mut v = Vec::with_capacity(2);
        if !primary_revoked {
            v.push(self.primary);
        }
        v.extend(self.backup);
        v
    }

    fn is_backup(&self, kid: &str) -> bool {
        self.backup.is_some_and(|(k, _)| k == kid)
    }
}

/// Mức cao nhất đã nhận của một khoá.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Held {
    so: u64,
    /// SHA-256 (hex) của phần JSON được ký.
    bam: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct State {
    v: u32,
    #[serde(default)]
    khoa_chinh_bi_thay: bool,
    #[serde(default)]
    giu: BTreeMap<String, Held>,
}

/// Kết quả đưa một bản phát vào kho.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Offer {
    /// Bản mới hợp lệ đã thay bản tốt cuối.
    Accepted(Directory),
    /// Đúng bản đang giữ (cùng khoá, cùng số, cùng nội dung): không đổi gì.
    Unchanged,
}

/// Kho bản tốt cuối trong một thư mục.
#[derive(Debug, Clone)]
pub struct Store {
    dir: PathBuf,
    ring: KeyRing,
}

/// Khoá chung cho mọi [`Store`] trong tiến trình (kể cả nhiều đối tượng cùng thư mục).
static IN_PROCESS: Mutex<()> = Mutex::new(());

/// Giữ cả hai lớp khoá; thả ra khi hết phạm vi (đóng tệp = nhả khoá tệp).
struct Locked {
    _file: Option<fs::File>,
    _process: MutexGuard<'static, ()>,
}

struct Checked {
    kid: &'static str,
    held: Held,
    dir: Directory,
}

impl Store {
    /// Kho trong `dir` (tạo khi ghi lần đầu), kiểm bằng `ring`.
    pub fn new(dir: impl Into<PathBuf>, ring: KeyRing) -> Self {
        Self {
            dir: dir.into(),
            ring,
        }
    }

    /// Bản tốt cuối (kiểm lại chữ ký + lược đồ). Chưa có/hỏng ⇒ thử `bundled` (bản mang theo bộ cài) và giữ nó nếu hợp lệ.
    /// Không có gì hợp lệ ⇒ `None` (app hiện trạng thái trống, mục riêng trên máy vẫn còn).
    #[must_use]
    pub fn current(&self, bundled: Option<&[u8]>) -> Option<Directory> {
        let _lock = self.lock().ok()?;
        if let Some((_, c)) = self.good(&self.state()) {
            return Some(c.dir);
        }
        match self.offer_locked(bundled?) {
            Ok(Offer::Accepted(d)) => Some(d),
            // Bản mang theo thấp hơn mức đã giữ (bản cài cũ hơn bản đã nhận): không lùi; bản đã nhận bị mất thì đành trống.
            Ok(Offer::Unchanged) | Err(_) => None,
        }
    }

    /// `ETag` để hỏi lại có điều kiện: TỰ TÍNH từ byte đang giữ (MD5 trong ngoặc kép, đúng cách R2 sinh), không bao giờ lưu hay gửi lại
    /// giá trị máy chủ trả - máy chủ bị chiếm không cấp được mã định danh cho từng máy (ADR-0019 mục 2.4 điểm 4). MD5 ở đây chỉ là nhãn
    /// đệm, không phải lớp bảo vệ. Bản đang giữ hỏng ⇒ `None` (phải tải lại đủ, không nhận 304).
    #[must_use]
    pub fn etag(&self) -> Option<String> {
        let _lock = self.lock().ok()?;
        let (bytes, _) = self.good(&self.state())?;
        Some(format!("\"{}\"", hex(&Md5::digest(&bytes))))
    }

    /// Đưa `bytes` vừa tải vào kho. Bị bỏ ⇒ bản tốt cuối giữ nguyên. Lỗi ghi đĩa ⇒ [`Rejected::Storage`].
    pub fn offer(&self, bytes: &[u8]) -> Result<Offer, Rejected> {
        let _lock = self.lock().map_err(|_| Rejected::Storage)?;
        self.offer_locked(bytes)
    }

    fn offer_locked(&self, bytes: &[u8]) -> Result<Offer, Rejected> {
        let mut state = self.state();
        let c = verify_full(bytes, &self.ring, state.khoa_chinh_bi_thay)?;
        if let Some(h) = state.giu.get(c.kid) {
            if c.held.so < h.so || (c.held.so == h.so && c.held.bam != h.bam) {
                return Err(Rejected::Rollback);
            }
            if c.held == *h && self.good(&state).is_some() {
                return Ok(Offer::Unchanged);
            }
        }
        write_atomic(&self.dir, BIN, bytes).map_err(|_| Rejected::Storage)?;
        if self.ring.is_backup(c.kid) {
            state.khoa_chinh_bi_thay = true;
        }
        state.giu.insert(c.kid.to_owned(), c.held);
        self.save_state(&state).map_err(|_| Rejected::Storage)?;
        Ok(Offer::Accepted(c.dir))
    }

    fn lock(&self) -> io::Result<Locked> {
        // Luồng khác hoảng khi đang giữ khoá không làm hỏng dữ liệu (mọi lượt ghi đều nguyên tử) ⇒ dùng tiếp.
        let process = IN_PROCESS.lock().unwrap_or_else(PoisonError::into_inner);
        fs::create_dir_all(&self.dir)?;
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(self.dir.join(LOCK))?;
        let file = match file.lock() {
            Ok(()) => Some(file),
            // Nền tảng không có khoá tệp (app ở đó chỉ một tiến trình): khoá trong tiến trình là đủ.
            Err(e) if e.kind() == io::ErrorKind::Unsupported => None,
            Err(e) => return Err(e),
        };
        Ok(Locked {
            _file: file,
            _process: process,
        })
    }

    /// Bản trên đĩa khi nó còn dùng được: chữ ký + lược đồ đạt, khoá chưa bị thay, không thấp hơn mức đã nhận (tệp bị đổi bằng bản cũ
    /// ký thật ⇒ coi như mất).
    fn good(&self, state: &State) -> Option<(Vec<u8>, Checked)> {
        let bytes = self.stored()?;
        let c = self.check(&bytes, state.khoa_chinh_bi_thay)?;
        let current = state.giu.get(c.kid).is_none_or(|h| *h == c.held);
        current.then_some((bytes, c))
    }

    fn check(&self, bytes: &[u8], primary_revoked: bool) -> Option<Checked> {
        verify_full(bytes, &self.ring, primary_revoked).ok()
    }

    fn stored(&self) -> Option<Vec<u8>> {
        read_capped(&self.dir.join(BIN), MAX_FILE_BYTES)
    }

    /// Tệp trạng thái gộp với `danhba.bin` (nguồn có chữ ký): mức giữ không dưới bản đang có, cờ thu hồi bật nếu bản đó ký bằng
    /// khoá dự phòng. Tệp trạng thái hỏng/lạ ⇒ chỉ dựa vào `danhba.bin`.
    fn state(&self) -> State {
        let mut s: State = read_capped(&self.dir.join(STATE), MAX_STATE_BYTES)
            .and_then(|b| serde_json::from_slice(&b).ok())
            .filter(|s: &State| s.v == 1)
            .unwrap_or(State {
                v: 1,
                ..State::default()
            });
        // Kiểm bằng cả hai khoá: bản đang giữ ký bằng dự phòng thì chính nó bật lại cờ thu hồi.
        if let Some(c) = self.stored().and_then(|b| self.check(&b, false)) {
            if self.ring.is_backup(c.kid) {
                s.khoa_chinh_bi_thay = true;
            }
            if !(self.ring.primary.0 == c.kid && s.khoa_chinh_bi_thay) {
                let raise = s.giu.get(c.kid).is_none_or(|h| h.so <= c.held.so);
                if raise {
                    s.giu.insert(c.kid.to_owned(), c.held);
                }
            }
        }
        s
    }

    fn save_state(&self, s: &State) -> io::Result<()> {
        let bytes = serde_json::to_vec(s).map_err(io::Error::other)?;
        write_atomic(&self.dir, STATE, &bytes)
    }
}

fn verify_full(bytes: &[u8], ring: &KeyRing, primary_revoked: bool) -> Result<Checked, Rejected> {
    let (kid, release) = verify(bytes, &ring.allowed(primary_revoked))?;
    let dir = parse(release)?;
    let bam = hex(&Sha256::digest(&bytes[SIGNATURE_BYTES..]));
    Ok(Checked {
        kid,
        held: Held { so: dir.number, bam },
        dir,
    })
}

fn hex(b: &[u8]) -> String {
    use std::fmt::Write as _;
    b.iter().fold(String::with_capacity(b.len() * 2), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    })
}

fn read_capped(path: &Path, cap: usize) -> Option<Vec<u8>> {
    let f = fs::File::open(path).ok()?;
    let mut buf = Vec::new();
    f.take(cap as u64 + 1).read_to_end(&mut buf).ok()?;
    (buf.len() <= cap).then_some(buf)
}

fn write_atomic(dir: &Path, name: &str, data: &[u8]) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let path = dir.join(name);
    let tmp = dir.join(format!("{name}.tmp"));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, &path)?;
    // Đổi tên chỉ bền sau khi thư mục được ghi xuống (Windows không mở được thư mục kiểu này, NTFS tự ghi nhật ký).
    #[cfg(unix)]
    fs::File::open(dir)?.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use serde_json::json;

    fn sk(n: u8) -> SigningKey {
        SigningKey::from_bytes(&[n; 32])
    }

    fn ring() -> KeyRing {
        KeyRing {
            primary: ("chinh", sk(1).verifying_key().to_bytes()),
            backup: Some(("du-phong", sk(2).verifying_key().to_bytes())),
        }
    }

    /// Bản phát ký bằng khoá `key`, số `so`, tên mục `ten` (để tạo "cùng số khác nội dung").
    fn ban(key: u8, so: u64, ten: &str) -> Vec<u8> {
        let json = serde_json::to_vec(&json!({
            "dinh_dang": 1, "loai": "danh-ba", "san_pham": "tsutmylink", "so": so, "phat_luc": "2026-12-17T03:00:00Z",
            "nhom": [],
            "muc": [{ "khoa": "m1", "nhom": null, "ten": ten, "mo_ta": "", "url": "https://example.gov.vn/",
                      "tu_khoa": [], "sso": false, "thu_tu": 0 }]
        }))
        .unwrap();
        let mut out = sk(key).sign(&json).to_bytes().to_vec();
        out.extend_from_slice(&json);
        out
    }

    fn store() -> (tempfile::TempDir, Store) {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path().join("danhba"), ring());
        (d, s)
    }

    fn so(o: Offer) -> u64 {
        match o {
            Offer::Accepted(d) => d.number,
            Offer::Unchanged => 0,
        }
    }

    #[test]
    fn nhan_ban_moi_giu_ban_tot_cuoi() {
        let (_d, s) = store();
        assert_eq!(s.current(None), None);
        assert_eq!(so(s.offer(&ban(1, 3, "A")).unwrap()), 3);
        assert_eq!(s.offer(&ban(1, 3, "A")).unwrap(), Offer::Unchanged);
        // Bản hỏng không làm mất bản đang giữ.
        let mut hong = ban(1, 4, "B");
        hong[70] ^= 1;
        assert_eq!(s.offer(&hong).unwrap_err(), Rejected::BadSignature);
        assert_eq!(s.current(None).unwrap().number, 3);
        assert_eq!(so(s.offer(&ban(1, 4, "B")).unwrap()), 4);
        assert_eq!(s.current(None).unwrap().entries[0].ten, "B");
    }

    #[test]
    fn chong_ha_phien_ban_va_cung_so_khac_noi_dung() {
        let (_d, s) = store();
        s.offer(&ban(1, 5, "A")).unwrap();
        assert_eq!(s.offer(&ban(1, 4, "A")).unwrap_err(), Rejected::Rollback);
        assert_eq!(s.offer(&ban(1, 5, "B")).unwrap_err(), Rejected::Rollback);
        assert_eq!(s.current(None).unwrap().entries[0].ten, "A");
    }

    #[test]
    fn so_tinh_theo_tung_khoa_va_du_phong_thu_hoi_khoa_chinh() {
        let (_d, s) = store();
        s.offer(&ban(1, 900, "chiem")).unwrap();
        // Khoá dự phòng bắt đầu lại từ số nhỏ: vẫn nhận (so theo từng khoá).
        assert_eq!(so(s.offer(&ban(2, 1, "sach")).unwrap()), 1);
        // Từ đây khoá chính bị từ chối vĩnh viễn, kể cả số rất lớn và kể cả sau khi mở lại kho.
        assert_eq!(
            s.offer(&ban(1, 10_000, "chiem")).unwrap_err(),
            Rejected::BadSignature
        );
        let again = Store::new(s.dir.clone(), ring());
        assert_eq!(
            again.offer(&ban(1, 10_001, "chiem")).unwrap_err(),
            Rejected::BadSignature
        );
        assert_eq!(again.current(None).unwrap().entries[0].ten, "sach");
        assert_eq!(so(again.offer(&ban(2, 2, "sach")).unwrap()), 2);
    }

    #[test]
    fn xoa_tep_trang_thai_khong_bo_duoc_thu_hoi_hay_lam_lui_so() {
        let (_d, s) = store();
        s.offer(&ban(2, 7, "sach")).unwrap();
        fs::remove_file(s.dir.join(STATE)).unwrap();
        assert_eq!(s.offer(&ban(1, 99, "chiem")).unwrap_err(), Rejected::BadSignature);
        assert_eq!(s.offer(&ban(2, 6, "cu")).unwrap_err(), Rejected::Rollback);
        // Trạng thái bị sửa lùi số: bản đang giữ vẫn kéo mức lên lại.
        fs::write(
            s.dir.join(STATE),
            br#"{"v":1,"khoa_chinh_bi_thay":false,"giu":{"du-phong":{"so":1,"bam":"x"}}}"#,
        )
        .unwrap();
        assert_eq!(s.offer(&ban(2, 6, "cu")).unwrap_err(), Rejected::Rollback);
        assert_eq!(s.offer(&ban(1, 99, "chiem")).unwrap_err(), Rejected::BadSignature);
    }

    #[test]
    fn ban_mang_theo_bo_cai() {
        let (_d, s) = store();
        // Lần mở đầu: chưa có gì ⇒ dùng bản mang theo và giữ nó.
        assert_eq!(s.current(Some(&ban(1, 2, "cai"))).unwrap().number, 2);
        assert_eq!(s.offer(&ban(1, 1, "cu")).unwrap_err(), Rejected::Rollback);
        // Đã có bản mới hơn ⇒ bản mang theo bị bỏ qua.
        s.offer(&ban(1, 3, "moi")).unwrap();
        assert_eq!(s.current(Some(&ban(1, 2, "cai"))).unwrap().number, 3);
        // Bản mang theo hỏng và chưa có gì ⇒ trống, không hoảng.
        let (_d2, s2) = store();
        assert_eq!(s2.current(Some(b"rac")), None);
    }

    #[test]
    fn tep_tren_dia_bi_sua_thi_bo() {
        let (_d, s) = store();
        s.offer(&ban(1, 3, "A")).unwrap();
        let p = s.dir.join(BIN);
        let mut b = fs::read(&p).unwrap();
        let n = b.len();
        b[n - 3] ^= 1;
        fs::write(&p, b).unwrap();
        assert_eq!(s.current(None), None);
        // Mức số vẫn nhớ từ tệp trạng thái: không nhận lại bản cũ hơn.
        assert_eq!(s.offer(&ban(1, 2, "cu")).unwrap_err(), Rejected::Rollback);
        assert_eq!(so(s.offer(&ban(1, 3, "A")).unwrap()), 3);
    }

    #[test]
    fn etag_tu_tinh_tu_noi_dung_va_bo_khi_ban_giu_hong() {
        let (_d, s) = store();
        assert_eq!(s.etag(), None);
        s.offer(&ban(1, 1, "A")).unwrap();
        let a = s.etag().unwrap();
        assert!(a.len() == 34 && a.starts_with('"') && a.ends_with('"'));
        s.offer(&ban(1, 2, "B")).unwrap();
        assert_ne!(s.etag().unwrap(), a);
        fs::write(s.dir.join(BIN), b"hong").unwrap();
        assert_eq!(s.etag(), None);
    }

    #[test]
    fn tep_bi_doi_bang_ban_cu_ky_that_thi_coi_nhu_mat() {
        let (_d, s) = store();
        s.offer(&ban(1, 5, "moi")).unwrap();
        fs::write(s.dir.join(BIN), ban(1, 4, "cu")).unwrap();
        assert_eq!(s.current(None), None);
        assert_eq!(s.etag(), None);
        assert_eq!(s.offer(&ban(1, 4, "cu")).unwrap_err(), Rejected::Rollback);
        assert_eq!(so(s.offer(&ban(1, 5, "moi")).unwrap()), 5);
    }

    /// Hai lượt cùng lúc (hai đối tượng kho, như lượt tải + lượt mở app): thứ tự nào thì bản khoá dự phòng cũng thắng và cờ thu hồi còn.
    #[test]
    fn hai_luot_dong_thoi_khong_lam_mat_co_thu_hoi() {
        for _ in 0..40 {
            let (_d, s) = store();
            let gate = std::sync::Barrier::new(2);
            std::thread::scope(|t| {
                for b in [ban(1, 901, "chiem"), ban(2, 1, "sach")] {
                    let (s, gate) = (Store::new(s.dir.clone(), ring()), &gate);
                    t.spawn(move || {
                        gate.wait();
                        let _ = s.offer(&b);
                    });
                }
            });
            assert_eq!(s.current(None).unwrap().entries[0].ten, "sach");
            assert_eq!(
                s.offer(&ban(1, 902, "chiem")).unwrap_err(),
                Rejected::BadSignature
            );
        }
    }

    #[test]
    fn khong_co_khoa_du_phong() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(
            d.path(),
            KeyRing {
                primary: ring().primary,
                backup: None,
            },
        );
        assert_eq!(so(s.offer(&ban(1, 1, "A")).unwrap()), 1);
        assert_eq!(s.offer(&ban(2, 2, "B")).unwrap_err(), Rejected::BadSignature);
    }
}
