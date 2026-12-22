//! Dựng SPKI DER (RFC 5480) cho khoá công khai P-256 từ `BCRYPT_ECCPUBLIC_BLOB` của CNG.

use crate::LoiKhoa;

/// Phần đầu cố định của SPKI P-256 dạng điểm không nén: `SEQUENCE { SEQUENCE { id-ecPublicKey, prime256v1 },
/// BIT STRING (0 bit thừa) 04 || ... }`.
const DAU_SPKI_P256: [u8; 27] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86,
    0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
];

/// Độ dài SPKI P-256.
pub const DO_DAI_SPKI: usize = DAU_SPKI_P256.len() + 64;

/// `BCRYPT_ECDSA_PUBLIC_P256_MAGIC` ("ECS1", little-endian).
pub const MAGIC_P256_CONG_KHAI: u32 = 0x3153_4345;

/// SPKI DER từ toạ độ `x`, `y` (32 byte big-endian mỗi toạ độ).
#[must_use]
pub fn spki_p256(x: &[u8; 32], y: &[u8; 32]) -> [u8; DO_DAI_SPKI] {
    let mut ra = [0u8; DO_DAI_SPKI];
    let (dau, diem) = ra.split_at_mut(DAU_SPKI_P256.len());
    dau.copy_from_slice(&DAU_SPKI_P256);
    let (rx, ry) = diem.split_at_mut(32);
    rx.copy_from_slice(x);
    ry.copy_from_slice(y);
    ra
}

/// Đọc `BCRYPT_ECCKEY_BLOB { dwMagic, cbKey } || X || Y` (P-256 công khai) ⇒ SPKI DER. Sai magic/độ dài ⇒
/// [`LoiKhoa::DuLieuSai`].
pub fn tu_blob_cng(blob: &[u8]) -> Result<[u8; DO_DAI_SPKI], LoiKhoa> {
    let (dau, toa_do) = blob.split_at_checked(8).ok_or(LoiKhoa::DuLieuSai)?;
    let (magic, cb) = dau.split_at(4);
    let doc = |b: &[u8]| <[u8; 4]>::try_from(b).map(u32::from_le_bytes).unwrap_or_default();
    if doc(magic) != MAGIC_P256_CONG_KHAI || doc(cb) != 32 || toa_do.len() != 64 {
        return Err(LoiKhoa::DuLieuSai);
    }
    let (x, y) = toa_do.split_at(32);
    let x: &[u8; 32] = x.try_into().map_err(|_| LoiKhoa::DuLieuSai)?;
    let y: &[u8; 32] = y.try_into().map_err(|_| LoiKhoa::DuLieuSai)?;
    Ok(spki_p256(x, y))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// SPKI sinh độc lập bằng `openssl ec -pubout -outform DER` (khoá prime256v1 ngẫu nhiên, 22/12/2026).
    const SPKI_OPENSSL: &str = "3059301306072a8648ce3d020106082a8648ce3d0301070342000467a7b49333bb8f3bf03c95707d25643fe91a67e8cc703993d5d2651403b22b6041093d7bcd637e4295c0497cf06be0cad19618f0b338bf33ba31ded086253191";

    fn hex(s: &str) -> Vec<u8> {
        s.as_bytes()
            .chunks(2)
            .map(|c| u8::from_str_radix(std::str::from_utf8(c).unwrap_or("zz"), 16).unwrap_or_default())
            .collect()
    }

    fn blob(diem: &[u8]) -> Vec<u8> {
        let mut b = Vec::new();
        b.extend_from_slice(&MAGIC_P256_CONG_KHAI.to_le_bytes());
        b.extend_from_slice(&32u32.to_le_bytes());
        b.extend_from_slice(diem);
        b
    }

    #[test]
    fn dung_lai_dung_spki_cua_openssl() {
        let mau = hex(SPKI_OPENSSL);
        assert_eq!(mau.len(), DO_DAI_SPKI);
        let diem = mau.get(DO_DAI_SPKI - 64..).unwrap_or_default();
        assert_eq!(tu_blob_cng(&blob(diem)).map(|s| s.to_vec()), Ok(mau));
    }

    #[test]
    fn tu_choi_blob_sai() {
        let dung = blob(&[7u8; 64]);
        assert!(tu_blob_cng(&dung).is_ok());
        // Khoá riêng (ECS2), P-384 (cbKey 48), thiếu/thừa byte, rỗng.
        let mut rieng = dung.clone();
        rieng[3] = 0x32;
        let mut p384 = dung.clone();
        p384[4] = 48;
        let mut dai = dung.clone();
        dai.push(0);
        let ngan = dung.get(..71).unwrap_or_default();
        for sai in [rieng.as_slice(), p384.as_slice(), ngan, dai.as_slice(), &[]] {
            assert_eq!(tu_blob_cng(sai), Err(LoiKhoa::DuLieuSai));
        }
    }
}
