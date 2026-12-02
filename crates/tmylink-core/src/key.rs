//! Khoá CSDL 256-bit và giao diện tới kho khoá nền tảng (THREAT_MODEL T1, ADR-0004 mục 2).
//!
//! Khoá do kho khoá của hệ điều hành giữ (DPAPI/CNG, Android Keystore, Secret Service, Keychain - cài ở P4). Lõi chỉ
//! nhận khoá qua [`KeyProvider`], giữ trong bộ nhớ được xoá về 0 khi bỏ, không bao giờ ghi ra tệp hay nhật ký.

use std::fmt;

use zeroize::{Zeroize, Zeroizing};

use crate::error::{Error, Result};

/// Độ dài khoá (byte).
pub const KEY_LEN: usize = 32;

/// Khoá CSDL 256-bit. `Debug` không in giá trị; xoá về 0 khi bỏ.
#[derive(Clone)]
pub struct DbKey([u8; KEY_LEN]);

impl DbKey {
    /// Khoá ngẫu nhiên mới từ nguồn ngẫu nhiên của hệ điều hành.
    pub fn generate() -> Result<Self> {
        let mut bytes = [0u8; KEY_LEN];
        getrandom::fill(&mut bytes).map_err(|_| Error::KeyUnavailable)?;
        Ok(Self(bytes))
    }

    /// Tạo từ byte có sẵn (kho khoá nền tảng trả về).
    #[must_use]
    pub fn from_bytes(bytes: [u8; KEY_LEN]) -> Self {
        Self(bytes)
    }

    /// Byte của khoá - chỉ để chuyển cho kho khoá nền tảng cất giữ.
    #[must_use]
    pub fn as_bytes(&self) -> &[u8; KEY_LEN] {
        &self.0
    }

    /// Câu lệnh `PRAGMA key` dạng khoá thô SQLCipher (`x'<64 hex>'`, bỏ qua KDF vì khoá đã đủ 256 bit ngẫu nhiên).
    pub(crate) fn pragma(&self) -> Zeroizing<String> {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut s = Zeroizing::new(String::with_capacity(32 + KEY_LEN * 2));
        s.push_str("PRAGMA key = 'x''");
        for b in &self.0 {
            s.push(char::from(HEX[usize::from(b >> 4)]));
            s.push(char::from(HEX[usize::from(b & 0x0f)]));
        }
        s.push_str("''';");
        s
    }
}

impl Drop for DbKey {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

impl fmt::Debug for DbKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DbKey(<ẩn>)")
    }
}

/// Nguồn khoá CSDL. Bản thật (P4) đọc/tạo khoá trong kho khoá nền tảng; lần đầu chưa có thì tạo bằng
/// [`DbKey::generate`] và cất vào kho rồi mới trả về.
pub trait KeyProvider {
    /// Lấy khoá; chưa có thì tạo và cất.
    fn load_or_create(&self) -> Result<DbKey>;
}

/// Khoá giữ trong bộ nhớ - CHỈ cho kiểm thử, bench và công cụ chẩn đoán. App thật dùng kho khoá nền tảng.
#[derive(Debug, Clone)]
pub struct MemoryKeyProvider(DbKey);

impl MemoryKeyProvider {
    /// Khoá ngẫu nhiên mới.
    pub fn random() -> Result<Self> {
        DbKey::generate().map(Self)
    }

    /// Khoá cố định (vd. vector kiểm thử).
    #[must_use]
    pub fn new(key: DbKey) -> Self {
        Self(key)
    }
}

impl KeyProvider for MemoryKeyProvider {
    fn load_or_create(&self) -> Result<DbKey> {
        Ok(self.0.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pragma_is_raw_sqlcipher_key() {
        let k = DbKey::from_bytes([0xab; KEY_LEN]);
        let p = k.pragma();
        assert!(p.starts_with("PRAGMA key = 'x''abab"));
        assert!(p.ends_with("''';"));
        assert_eq!(p.len(), "PRAGMA key = 'x''".len() + 64 + "''';".len());
    }

    #[test]
    fn debug_hides_key() {
        let k = DbKey::from_bytes([7; KEY_LEN]);
        assert_eq!(format!("{k:?}"), "DbKey(<ẩn>)");
        assert!(!format!("{:?}", MemoryKeyProvider::new(k)).contains('7'));
    }

    #[test]
    fn generate_is_random() {
        let a = DbKey::generate().unwrap();
        let b = DbKey::generate().unwrap();
        assert_ne!(a.as_bytes(), b.as_bytes());
        assert_eq!(
            MemoryKeyProvider::new(a.clone())
                .load_or_create()
                .unwrap()
                .as_bytes(),
            a.as_bytes()
        );
    }
}
