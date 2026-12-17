//! Bản tốt cuối của Danh bạ trên đĩa + luật chống hạ phiên bản theo TỪNG khoá (ADR-0019 mục 2.4 điểm 2-4).
//!
//! Hai tệp trong `<dir>`: `danhba.bin` (đúng byte bản phát đã nhận, kiểm lại chữ ký mỗi lần đọc) và `danhba.state.json` (mức cao
//! nhất đã nhận của từng khoá, tập khoá đã bị thu hồi). Tệp trạng thái không ký, nên mỗi lần dùng nó được GỘP với chính
//! `danhba.bin`: xoá/sửa lùi tệp trạng thái không làm số lùi dưới bản đang giữ và không bỏ được cờ thu hồi nếu bản đang giữ ký bằng
//! khoá dự phòng. Ghi `danhba.bin` trước, trạng thái sau (mất điện giữa chừng ⇒ lần sau gộp lại đúng).
//!
//! Mọi chuỗi đọc-kiểm-ghi nằm trong khoá loại trừ (`Mutex` trong tiến trình + khoá tệp `danhba.lock` giữa các tiến trình): hai lượt chạy
//! đồng thời không ghi đè cờ thu hồi hay làm lùi số của nhau.
//!
//! Không để trong kho SQLCipher vì cùng lý do với bản kê (`integrity::cache`): dữ liệu công khai có chữ ký, phải đọc được khi kho khoá.
//! Mục riêng của người dùng (ghim, liên kết tự thêm, cờ giám sát) KHÔNG ở đây mà ở kho trên máy (QT4 mục 3).

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use md5::Md5;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::content::{Directory, parse};
use super::{MAX_JSON_BYTES, Rejected, SIGNATURE_BYTES, verify};
use crate::integrity::keys::PinnedKey;

const BIN: &str = "danhba.bin";
const STATE: &str = "danhba.state.json";
const LOCK: &str = "danhba.lock";
/// Chờ khoá tệp tối đa chừng này: tiến trình khác treo khi giữ khoá không được kéo app treo theo.
const LOCK_WAIT: Duration = Duration::from_secs(2);
const MAX_STATE_BYTES: usize = 64 * 1024;
/// Trần một tệp bản phát (chữ ký + JSON).
pub const MAX_FILE_BYTES: usize = SIGNATURE_BYTES + MAX_JSON_BYTES;

/// Cặp khoá ghim của Danh bạ: đang dùng + dự phòng (khoá riêng dự phòng cất ngoại tuyến, không ở máy chủ).
#[derive(Debug, Clone, Copy)]
pub struct KeyRing {
    /// Khoá Worker ký đang dùng.
    pub primary: PinnedKey,
    /// Khoá dự phòng; nhận một bản hợp lệ ký bằng nó ⇒ từ chối vĩnh viễn [`KeyRing::primary`].
    /// Phải là khoá CHƯA từng ký bản nào: ghim khoá cũ vào đây làm máy còn giữ bản cũ thu hồi nhầm khoá chính mới
    /// (runbook `KHOA-KY-DANH-BA.md` mục 4).
    pub backup: Option<PinnedKey>,
}

impl KeyRing {
    /// Khoá còn được tin: cặp ghim trừ các khoá đã bị thu hồi trên máy này.
    fn allowed(&self, revoked: &BTreeSet<String>) -> Vec<PinnedKey> {
        std::iter::once(self.primary)
            .chain(self.backup)
            .filter(|(_, k)| !revoked.contains(&hex(k)))
            .collect()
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
    /// Khoá công khai (hex) bị từ chối vĩnh viễn. Ghi CHÍNH khoá, không ghi "khoá chính": bản app sau khi xoay ghim cặp mới thì khoá chính
    /// mới không bị vạ lây (runbook `KHOA-KY-DANH-BA.md` mục 4).
    #[serde(default)]
    thu_hoi: BTreeSet<String>,
    /// Theo khoá công khai (hex), không theo `kid`: đổi tên hay đổi vai chính/dự phòng không làm mất mức đã giữ.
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
    /// Khoá công khai đã ký (hex).
    key: String,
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
        let lock = self.lock();
        // Không khoá/ghi được (thư mục chỉ đọc, đĩa đầy) thì vẫn ĐỌC được: hiện bản đã kiểm, chỉ là không lưu thêm gì.
        let state = match &lock {
            Ok(_) => self
                .synced_state()
                .unwrap_or_else(|_| self.merged(self.state_on_disk())),
            Err(_) => self.merged(self.state_on_disk()),
        };
        if let Some((_, c)) = self.good(&state) {
            return Some(c.dir);
        }
        // Bản mang theo thấp hơn mức đã giữ (bản cài cũ hơn bản đã nhận): không lùi; bản đã nhận bị mất thì đành trống.
        let bundled = bundled?;
        let c = self.admit(bundled, &state).ok()?;
        if lock.is_ok() {
            let _ = self.offer_locked(bundled);
        }
        Some(c.dir)
    }

    /// Đưa bản mang theo bộ cài vào kho nếu nó MỚI HƠN bản đang giữ (bộ cài mới hơn bản đã nhận): nâng mức chống hạ phiên bản
    /// lên ngang bản kèm theo, để một bản cũ hợp lệ bị phát lại không lọt qua. Cũ hơn/hỏng/lỗi ghi ⇒ bỏ qua, không ảnh hưởng gì.
    pub fn adopt_bundled(&self, bundled: &[u8]) {
        let _ = self.offer(bundled);
    }

    /// `ETag` để hỏi lại có điều kiện: TỰ TÍNH từ byte đang giữ (MD5 trong ngoặc kép, đúng cách R2 sinh), không bao giờ lưu hay gửi lại
    /// giá trị máy chủ trả - máy chủ bị chiếm không cấp được mã định danh cho từng máy (ADR-0019 mục 2.4 điểm 4). MD5 ở đây chỉ là nhãn
    /// đệm, không phải lớp bảo vệ. Bản đang giữ hỏng ⇒ `None` (phải tải lại đủ, không nhận 304).
    #[must_use]
    pub fn etag(&self) -> Option<String> {
        let _lock = self.lock();
        let (bytes, _) = self.good(&self.merged(self.state_on_disk()))?;
        Some(format!("\"{}\"", hex(&Md5::digest(&bytes))))
    }

    /// Đưa `bytes` vừa tải vào kho. Bị bỏ ⇒ bản tốt cuối giữ nguyên. Lỗi ghi đĩa ⇒ [`Rejected::Storage`].
    pub fn offer(&self, bytes: &[u8]) -> Result<Offer, Rejected> {
        let _lock = self.lock().map_err(|_| Rejected::Storage)?;
        self.offer_locked(bytes)
    }

    fn offer_locked(&self, bytes: &[u8]) -> Result<Offer, Rejected> {
        let mut state = self.synced_state().map_err(|_| Rejected::Storage)?;
        let c = self.admit(bytes, &state)?;
        if state.giu.get(&c.key) == Some(&c.held) && self.good(&state).is_some() {
            return Ok(Offer::Unchanged);
        }
        write_atomic(&self.dir, BIN, bytes).map_err(|_| Rejected::Storage)?;
        self.record(&mut state, &c);
        self.save_state(&state).map_err(|_| Rejected::Storage)?;
        Ok(Offer::Accepted(c.dir))
    }

    /// Kiểm đủ một bản theo `state`: chữ ký bằng khoá còn tin, lược đồ, không lùi số, không cùng số khác nội dung.
    fn admit(&self, bytes: &[u8], state: &State) -> Result<Checked, Rejected> {
        let c = verify_full(bytes, &self.ring, &state.thu_hoi)?;
        match state.giu.get(&c.key) {
            Some(h) if c.held.so < h.so || (c.held.so == h.so && c.held.bam != h.bam) => {
                Err(Rejected::Rollback)
            }
            _ => Ok(c),
        }
    }

    /// Ghi nhận bản `c` vào `state`: mức giữ của khoá đã ký; ký bằng khoá dự phòng ⇒ thu hồi khoá chính của cặp đang ghim.
    fn record(&self, state: &mut State, c: &Checked) {
        state.giu.insert(c.key.clone(), c.held.clone());
        self.revoke_replaced(state);
    }

    /// Đã từng nhận bản của khoá dự phòng đang ghim ⇒ khoá chính đang ghim bị thu hồi.
    fn revoke_replaced(&self, state: &mut State) {
        if self
            .ring
            .backup
            .is_some_and(|(_, k)| state.giu.contains_key(&hex(&k)))
        {
            state.thu_hoi.insert(hex(&self.ring.primary.1));
        }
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
        let deadline = Instant::now() + LOCK_WAIT;
        let file = loop {
            match file.try_lock() {
                Ok(()) => break Some(file),
                Err(fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                Err(fs::TryLockError::WouldBlock) => return Err(io::ErrorKind::TimedOut.into()),
                // Nền tảng không có khoá tệp (app ở đó chỉ một tiến trình): khoá trong tiến trình là đủ.
                Err(fs::TryLockError::Error(e)) if e.kind() == io::ErrorKind::Unsupported => break None,
                Err(fs::TryLockError::Error(e)) => return Err(e),
            }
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
        let c = self.admit(&bytes, state).ok()?;
        Some((bytes, c))
    }

    fn stored(&self) -> Option<Vec<u8>> {
        read_capped(&self.dir.join(BIN), MAX_FILE_BYTES)
    }

    /// Tệp trạng thái như trên đĩa; thiếu/hỏng/lạ ⇒ trạng thái trống.
    fn state_on_disk(&self) -> State {
        read_capped(&self.dir.join(STATE), MAX_STATE_BYTES)
            .and_then(|b| serde_json::from_slice(&b).ok())
            .filter(|s: &State| s.v == 1)
            .unwrap_or(State {
                v: 1,
                ..State::default()
            })
    }

    /// Gộp với `danhba.bin` (nguồn có chữ ký): mức giữ không dưới bản đang có (cùng số thì bản đã ký thắng), khoá chính bị thu hồi nếu
    /// bản đó ký bằng khoá dự phòng.
    fn merged(&self, mut s: State) -> State {
        if let Some(c) = self
            .stored()
            .and_then(|b| verify_full(&b, &self.ring, &s.thu_hoi).ok())
            && s.giu.get(&c.key).is_none_or(|h| h.so <= c.held.so)
        {
            self.record(&mut s, &c);
        }
        self.revoke_replaced(&mut s);
        s
    }

    /// [`Store::merged`] rồi ghi lại ngay nếu khác tệp trên đĩa (lượt trước mất điện giữa hai lần ghi): cờ thu hồi không được chỉ nằm
    /// trong `danhba.bin`, kẻo tệp đó hỏng về sau là khoá cũ sống lại. Phải đang giữ khoá.
    fn synced_state(&self) -> io::Result<State> {
        let disk = self.state_on_disk();
        let merged = self.merged(disk.clone());
        if merged != disk {
            self.save_state(&merged)?;
        }
        Ok(merged)
    }

    fn save_state(&self, s: &State) -> io::Result<()> {
        let bytes = serde_json::to_vec(s).map_err(io::Error::other)?;
        write_atomic(&self.dir, STATE, &bytes)
    }
}

fn verify_full(bytes: &[u8], ring: &KeyRing, revoked: &BTreeSet<String>) -> Result<Checked, Rejected> {
    // Thử từng khoá một để biết CHÍNH khoá đã ký, không suy từ `kid` (hai khoá lỡ trùng `kid` vẫn phải phân biệt được chính/dự phòng).
    let (key, release) = ring
        .allowed(revoked)
        .into_iter()
        .find_map(|k| match verify(bytes, &[k]) {
            Err(Rejected::BadSignature) => None,
            r => Some(r.map(|(_, release)| (hex(&k.1), release))),
        })
        .ok_or(Rejected::BadSignature)??;
    let dir = parse(release)?;
    let bam = hex(&Sha256::digest(&bytes[SIGNATURE_BYTES..]));
    Ok(Checked {
        key,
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
        let lui = json!({ "v": 1, "thu_hoi": [], "giu": { (hex(&ring().backup.unwrap().1)): { "so": 1, "bam": "x" } } });
        fs::write(s.dir.join(STATE), lui.to_string()).unwrap();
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
        s.adopt_bundled(&ban(1, 2, "cai"));
        assert_eq!(s.current(None).unwrap().number, 3);
        // Bộ cài mới hơn bản đã nhận ⇒ nâng mức: bản #4 cũ phát lại bị bỏ, không có mạng vẫn thấy bản kèm theo.
        s.adopt_bundled(&ban(1, 5, "cai-moi"));
        assert_eq!(s.current(None).unwrap().number, 5);
        assert_eq!(s.offer(&ban(1, 4, "cu")).unwrap_err(), Rejected::Rollback);
        s.adopt_bundled(b"rac");
        assert_eq!(s.current(None).unwrap().number, 5);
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

    fn khoa(n: u8) -> PinnedKey {
        ("khoa", sk(n).verifying_key().to_bytes())
    }

    /// Runbook mục 4: sau khi dùng khoá dự phòng, bản app mới ghim cặp mới. Khoá chính MỚI phải dùng được, khoá cũ vẫn bị từ chối.
    #[test]
    fn xoay_khoa_sau_khi_dung_du_phong_khong_lam_ket_cap_nhat() {
        // Kiểu 1: dự phòng cũ lên làm khoá chính, thêm dự phòng mới.
        let (_d, s) = store();
        s.offer(&ban(1, 900, "chiem")).unwrap();
        s.offer(&ban(2, 1, "sach")).unwrap();
        let moi = Store::new(
            s.dir.clone(),
            KeyRing {
                primary: ("chinh", khoa(2).1),
                backup: Some(("du-phong", khoa(3).1)),
            },
        );
        assert_eq!(moi.current(None).unwrap().entries[0].ten, "sach");
        assert_eq!(so(moi.offer(&ban(2, 2, "sach2")).unwrap()), 2);
        assert_eq!(
            moi.offer(&ban(1, 999, "chiem")).unwrap_err(),
            Rejected::BadSignature
        );

        // Kiểu 2: cặp mới hoàn toàn, có bản mang theo bộ cài. Lỡ ghim lại khoá đã thu hồi làm dự phòng cũng không sống lại.
        let (_d, s) = store();
        s.offer(&ban(2, 1, "sach")).unwrap();
        let moi = Store::new(
            s.dir.clone(),
            KeyRing {
                primary: ("chinh", khoa(4).1),
                backup: Some(("du-phong", khoa(1).1)),
            },
        );
        assert_eq!(
            moi.current(Some(&ban(4, 1, "cai"))).unwrap().entries[0].ten,
            "cai"
        );
        assert_eq!(so(moi.offer(&ban(4, 2, "moi")).unwrap()), 2);
        assert_eq!(
            moi.offer(&ban(1, 999, "chiem")).unwrap_err(),
            Rejected::BadSignature
        );
    }

    /// Mất điện sau khi ghi `danhba.bin` (khoá dự phòng) mà chưa ghi trạng thái: lượt kế phải ghi bền cờ thu hồi, để tệp bin hỏng về sau
    /// không làm khoá chính sống lại.
    #[test]
    fn mat_dien_giua_hai_lan_ghi_thi_luot_sau_ghi_bu_co_thu_hoi() {
        for mo_app in [true, false] {
            let (_d, s) = store();
            s.offer(&ban(1, 3, "A")).unwrap();
            fs::write(s.dir.join(BIN), ban(2, 1, "sach")).unwrap();
            if mo_app {
                assert_eq!(s.current(None).unwrap().entries[0].ten, "sach");
            } else {
                assert_eq!(s.offer(&ban(2, 1, "sach")).unwrap(), Offer::Unchanged);
            }
            fs::write(s.dir.join(BIN), b"hong").unwrap();
            assert_eq!(s.offer(&ban(1, 10, "chiem")).unwrap_err(), Rejected::BadSignature);
        }
    }

    /// Thu hồi dựa vào chính khoá đã ký và mức đã giữ, không dựa vào tên `kid` hay vai trò lúc nhận.
    #[test]
    fn thu_hoi_khi_trung_kid_va_khi_ha_ve_app_cu() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(
            d.path(),
            KeyRing {
                primary: khoa(1),
                backup: Some(khoa(2)),
            },
        );
        s.offer(&ban(2, 1, "sach")).unwrap();
        assert_eq!(s.offer(&ban(1, 9, "chiem")).unwrap_err(), Rejected::BadSignature);

        // App mới (khoá 2 là chính) đã nhận bản khoá 2, rồi hạ về app cũ (khoá 2 là dự phòng) và tệp bin hỏng.
        let d = tempfile::tempdir().unwrap();
        let moi = KeyRing {
            primary: khoa(2),
            backup: Some(khoa(3)),
        };
        Store::new(d.path(), moi).offer(&ban(2, 5, "sach")).unwrap();
        fs::write(d.path().join(BIN), b"hong").unwrap();
        let cu = Store::new(d.path(), ring());
        assert_eq!(cu.offer(&ban(1, 9, "chiem")).unwrap_err(), Rejected::BadSignature);
    }

    #[test]
    fn khong_khoa_duoc_thi_van_doc_nhung_khong_ghi() {
        // Không mở được tệp khoá (như thư mục chỉ đọc): `danhba.lock` là một thư mục.
        let (_d, s) = store();
        s.offer(&ban(1, 3, "A")).unwrap();
        fs::remove_file(s.dir.join(LOCK)).unwrap();
        fs::create_dir(s.dir.join(LOCK)).unwrap();
        assert_eq!(s.current(None).unwrap().number, 3);
        assert!(s.etag().is_some());
        assert_eq!(s.offer(&ban(1, 4, "B")).unwrap_err(), Rejected::Storage);

        // Chưa có gì trên đĩa: vẫn hiện được bản mang theo bộ cài.
        let (_d, s) = store();
        fs::create_dir_all(s.dir.join(LOCK)).unwrap();
        assert_eq!(s.current(Some(&ban(1, 2, "cai"))).unwrap().number, 2);
        assert!(!s.dir.join(BIN).exists());

        // Nơi khác giữ khoá mãi: chờ có hạn rồi báo lỗi ghi, không treo.
        let (_d, s) = store();
        s.offer(&ban(1, 3, "A")).unwrap();
        let khac = fs::File::open(s.dir.join(LOCK)).unwrap();
        khac.lock().unwrap();
        assert_eq!(s.offer(&ban(1, 4, "B")).unwrap_err(), Rejected::Storage);
        assert_eq!(s.current(None).unwrap().number, 3);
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
