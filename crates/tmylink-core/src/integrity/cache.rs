//! Đệm bản kê trên đĩa: `<dir>/versions.json` + `<dir>/versions.json.sig`, đúng các byte đã tải và đã kiểm.
//!
//! Không để trong kho SQLCipher: bảng `settings` đồng bộ giữa các máy và ghi nhật ký kiểm toán (mỗi lượt kiểm 6 giờ một
//! dòng), còn cổng phải quyết được cả khi kho đang khoá. Bản kê là dữ liệu công khai có chữ ký - tệp bị sửa thì chữ
//! ký hỏng và bị bỏ như không có (không khoá, không huy hiệu).

use super::keys::PinnedKey;
use super::manifest::{MAX_MANIFEST_BYTES, MAX_SIGNATURE_BYTES, Manifest, verify};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

const BODY: &str = "versions.json";
const SIG: &str = "versions.json.sig";

/// Thư mục đệm bản kê.
#[derive(Debug, Clone)]
pub struct Cache {
    dir: PathBuf,
}

impl Cache {
    /// Đệm trong `dir` (tạo khi ghi lần đầu).
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    /// Byte bản kê + chữ ký đã đệm (chưa kiểm). Thiếu/quá cỡ ⇒ `None`.
    #[must_use]
    pub fn load_raw(&self) -> Option<(Vec<u8>, Vec<u8>)> {
        let body = read_capped(&self.dir.join(BODY), MAX_MANIFEST_BYTES)?;
        let sig = read_capped(&self.dir.join(SIG), MAX_SIGNATURE_BYTES)?;
        Some((body, sig))
    }

    /// Bản kê đã đệm, kiểm lại chữ ký và hạn tại `now`. Hỏng/hết hạn ⇒ `None`.
    #[must_use]
    pub fn load(&self, now: i64, keys: &[PinnedKey]) -> Option<Manifest> {
        let (body, sig) = self.load_raw()?;
        verify(&body, &sig, now, None, keys).ok()
    }

    /// Ghi đè đệm bằng cặp đã kiểm. Ghi tệp tạm rồi đổi tên, chữ ký sau cùng: mất điện giữa chừng để lại cặp lệch
    /// ⇒ chữ ký hỏng ⇒ coi như không có đệm (an toàn), không bao giờ là bản kê nửa vời được tin.
    pub fn save(&self, body: &[u8], sig: &[u8]) -> io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        write_atomic(&self.dir.join(BODY), body)?;
        write_atomic(&self.dir.join(SIG), sig)
    }
}

fn read_capped(path: &Path, cap: usize) -> Option<Vec<u8>> {
    let f = fs::File::open(path).ok()?;
    let mut buf = Vec::new();
    f.take(cap as u64 + 1).read_to_end(&mut buf).ok()?;
    (buf.len() <= cap).then_some(buf)
}

fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let tmp = path.with_extension("tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)
}
