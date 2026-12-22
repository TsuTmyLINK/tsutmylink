//! Chữ ký ES256 cho thách thức phiên. Khoá riêng nằm trong kho khoá phần cứng (Android Keystore / Windows TPM - ADR-0022
//! mục 2.4) và KHÔNG bao giờ vào lõi: app ký qua [`KyThietBi`]. Máy chủ kiểm bằng WebCrypto ⇒ cần chữ ký THÔ `r || s` 64
//! byte (IEEE P1363); Android Keystore và JCA trả DER ⇒ [`chu_ky_tho`] đổi.

use std::future::Future;

use crate::loi::{KetQua, Loi};

/// Nguồn chữ ký của thiết bị (khoá P-256 không xuất được).
pub trait KyThietBi: Send + Sync {
    /// Ký `du_lieu` bằng ECDSA P-256 + SHA-256; trả chữ ký DER hoặc thô 64 byte. Lỗi (người dùng huỷ xác thực, kho khoá
    /// mất khoá) ⇒ [`Loi::Ky`].
    fn ky(&self, du_lieu: Vec<u8>) -> impl Future<Output = KetQua<Vec<u8>>> + Send;
}

/// Đổi chữ ký ES256 (DER hoặc thô) về dạng thô `r || s` 64 byte. DER phải đúng khuôn tối giản (một SEQUENCE hai INTEGER
/// dương, không byte thừa). 64 byte có thể là DER (r, s ngắn: SEQUENCE dài 62) ⇒ thử DER trước, không khớp mới coi là thô.
pub fn chu_ky_tho(ky: &[u8]) -> KetQua<[u8; 64]> {
    if let Ok(tho) = <[u8; 64]>::try_from(ky) {
        return Ok(tu_der(ky).unwrap_or(tho));
    }
    tu_der(ky)
}

fn tu_der(ky: &[u8]) -> KetQua<[u8; 64]> {
    let sai = || Loi::Ky;
    let (&the, sau) = ky.split_first().ok_or_else(sai)?;
    let (&dai, than) = sau.split_first().ok_or_else(sai)?;
    if the != 0x30 || dai & 0x80 != 0 || usize::from(dai) != than.len() {
        return Err(sai());
    }
    let mut ra = [0u8; 64];
    let mut con = than;
    for nua in ra.as_chunks_mut::<32>().0 {
        let (&t, s) = con.split_first().ok_or_else(sai)?;
        let (&n, s) = s.split_first().ok_or_else(sai)?;
        let n = usize::from(n);
        if t != 0x02 || n == 0 || n > 33 || s.len() < n {
            return Err(sai());
        }
        let (so, s) = s.split_at(n);
        // Số dương tối giản: byte đầu 0x00 chỉ khi byte sau có bit cao; không âm.
        if so[0] & 0x80 != 0 || (n > 1 && so[0] == 0 && so[1] & 0x80 == 0) {
            return Err(sai());
        }
        let so = if n == 33 { &so[1..] } else { so };
        nua[32 - so.len()..].copy_from_slice(so);
        con = s;
    }
    if con.is_empty() { Ok(ra) } else { Err(sai()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn doi_der_sang_tho() {
        let mut r = [0u8; 32];
        r[0] = 0x80;
        r[31] = 1;
        let s = [0x11u8; 32];
        // r có bit cao ⇒ DER thêm 0x00; s đủ 32 byte.
        let mut der = vec![0x30, 2 + 33 + 2 + 32, 0x02, 33, 0x00];
        der.extend_from_slice(&r);
        der.extend_from_slice(&[0x02, 32]);
        der.extend_from_slice(&s);
        let tho = chu_ky_tho(&der).unwrap();
        assert_eq!(&tho[..32], &r);
        assert_eq!(&tho[32..], &s);
        // s ngắn (byte đầu 0 bị bỏ trong DER) ⇒ đệm trái.
        let der2 = [0x30, 6, 0x02, 1, 0x05, 0x02, 1, 0x07];
        let t2 = chu_ky_tho(&der2).unwrap();
        assert_eq!((t2[31], t2[63], t2[0]), (5, 7, 0));
        assert_eq!(chu_ky_tho(&[9u8; 64]).unwrap(), [9u8; 64]);
        // DER dài ĐÚNG 64 byte (r 30 byte, s 28 byte) vẫn đọc là DER, không phải thô.
        let mut der64 = vec![0x30, 62, 0x02, 30];
        der64.extend_from_slice(&[0x12u8; 30]);
        der64.extend_from_slice(&[0x02, 28]);
        der64.extend_from_slice(&[0x34u8; 28]);
        assert_eq!(der64.len(), 64);
        let t3 = chu_ky_tho(&der64).unwrap();
        assert_eq!(
            (t3[0], t3[1], t3[2], t3[32], t3[35], t3[36]),
            (0, 0, 0x12, 0, 0, 0x34)
        );
    }

    #[test]
    fn tu_choi_der_hong() {
        let hong: [&[u8]; 7] = [
            &[],
            &[0x30, 3, 0x02, 1, 5],
            &[0x30, 6, 0x02, 1, 0x85, 0x02, 1, 7],       // âm
            &[0x30, 7, 0x02, 2, 0x00, 0x05, 0x02, 1, 7], // 0x00 thừa
            &[0x30, 9, 0x02, 1, 5, 0x02, 1, 7, 0, 0, 0], // độ dài lệch
            &[0x31, 6, 0x02, 1, 5, 0x02, 1, 7],
            &[0x30, 8, 0x02, 1, 5, 0x02, 1, 7, 0, 0], // byte thừa sau s
        ];
        for h in hong {
            assert!(chu_ky_tho(h).is_err(), "{h:?}");
        }
    }
}
