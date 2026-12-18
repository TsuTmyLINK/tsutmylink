//! Kiểm bản phát Danh bạ hệ thống (ADR-0019 mục 2.4, ADR-0037 mục 2.1).
//!
//! Tệp = 64 byte chữ ký Ed25519 + JSON được ký (xem `admin/ky/dinh-dang.ts`). Thứ tự bắt buộc: giới hạn kích thước ⇒ chữ ký
//! (`verify_strict`, trên TOÀN BỘ byte JSON, thử từng khoá ghim) ⇒ RỒI MỚI phân tích JSON ⇒ kiểm tên sản phẩm, loại, phiên bản
//! định dạng, số phát hành. Sai bất kỳ điểm nào ⇒ bỏ (người gọi giữ bản tốt cuối). Lược đồ nhóm/mục: [`content`]; so số phát hành
//! theo từng khoá, khoá dự phòng, bản tốt cuối: [`store`]; lượt tải: `feed`.

use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use serde_json::Value;

use crate::integrity::keys::PinnedKey;

pub mod apply;
pub mod content;
#[cfg(feature = "monitor")]
pub mod feed;
pub mod store;

pub use content::{Directory, Entry, Group};
pub use store::{KeyRing, Offer, Store};

/// Số byte chữ ký Ed25519 ở đầu tệp.
pub const SIGNATURE_BYTES: usize = 64;
/// Trần phần JSON được ký (khớp `TRAN_JSON_BYTE` ở `admin/ky/dinh-dang.ts`).
pub const MAX_JSON_BYTES: usize = 512 * 1024;
const PRODUCT: &str = "tsutmylink";
const KIND: &str = "danh-ba";
const FORMAT: u32 = 1;
/// Số phát hành lớn nhất Worker ký cấp được (số nguyên an toàn của JavaScript).
const MAX_NUMBER: u64 = (1 << 53) - 1;

/// Bản phát đã qua chữ ký. `groups`/`entries` chỉ là mảng JSON; kiểm lược đồ từng mục thuộc tầng dùng (QT4).
#[derive(Debug, Clone, PartialEq)]
pub struct Release {
    /// Số phát hành (tăng dần, do Worker ký cấp).
    pub number: u64,
    /// Thời điểm phát (ISO 8601 UTC) để app hiện tuổi danh bạ.
    pub issued_at: String,
    /// Các nhóm.
    pub groups: Vec<Value>,
    /// Các mục.
    pub entries: Vec<Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
/// Lý do bỏ một bản phát.
pub enum Rejected {
    /// Tệp quá lớn.
    #[error("tệp quá lớn")]
    TooLarge,
    /// Tệp thiếu chữ ký hoặc rỗng.
    #[error("tệp thiếu chữ ký hoặc rỗng")]
    Malformed,
    /// Chữ ký không khớp khoá nào đã ghim.
    #[error("chữ ký không khớp khoá nào đã ghim")]
    BadSignature,
    /// Json không hợp lệ.
    #[error("JSON không hợp lệ")]
    InvalidJson,
    /// Không phải bản phát của sản phẩm này.
    #[error("không phải bản phát của sản phẩm này")]
    WrongProduct,
    /// Không phải danh bạ.
    #[error("không phải danh bạ")]
    WrongKind,
    /// Phiên bản định dạng chưa hỗ trợ.
    #[error("phiên bản định dạng chưa hỗ trợ")]
    UnsupportedFormat,
    /// Số phát hành ngoài khoảng cho phép.
    #[error("số phát hành ngoài khoảng cho phép")]
    BadNumber,
    /// Thời điểm phát không đúng dạng ISO 8601 UTC.
    #[error("thời điểm phát sai định dạng")]
    BadIssuedAt,
    /// Nhóm/mục sai lược đồ (trường lạ, khoá, chuỗi, URL...).
    #[error("nội dung danh bạ sai lược đồ")]
    BadContent,
    /// Số phát hành thấp hơn bản đang giữ của cùng khoá, hoặc bằng mà khác nội dung.
    #[error("bản phát cũ hơn bản đang giữ")]
    Rollback,
    /// Không ghi được bản tốt cuối xuống đĩa.
    #[error("không ghi được danh bạ xuống đĩa")]
    Storage,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    san_pham: String,
    loai: String,
    dinh_dang: u32,
    so: u64,
    phat_luc: String,
    nhom: Vec<Value>,
    muc: Vec<Value>,
}

/// Kiểm `bytes` (tệp nhận được) bằng `keys`; trả `kid` đã ký cùng bản phát.
pub fn verify(bytes: &[u8], keys: &[PinnedKey]) -> Result<(&'static str, Release), Rejected> {
    if bytes.len() > SIGNATURE_BYTES + MAX_JSON_BYTES {
        return Err(Rejected::TooLarge);
    }
    if bytes.len() <= SIGNATURE_BYTES {
        return Err(Rejected::Malformed);
    }
    let (sig, json) = bytes.split_at(SIGNATURE_BYTES);
    let sig: [u8; SIGNATURE_BYTES] = sig.try_into().map_err(|_| Rejected::Malformed)?;
    let sig = Signature::from_bytes(&sig);
    let kid = keys
        .iter()
        .find(|(_, key)| VerifyingKey::from_bytes(key).is_ok_and(|k| k.verify_strict(json, &sig).is_ok()))
        .map(|(kid, _)| *kid)
        .ok_or(Rejected::BadSignature)?;

    // Đã có chữ ký hợp lệ: từ đây mới phân tích.
    let env: Envelope = serde_json::from_slice(json).map_err(|_| Rejected::InvalidJson)?;
    if env.san_pham != PRODUCT {
        return Err(Rejected::WrongProduct);
    }
    if env.loai != KIND {
        return Err(Rejected::WrongKind);
    }
    if env.dinh_dang != FORMAT {
        return Err(Rejected::UnsupportedFormat);
    }
    if env.so == 0 || env.so > MAX_NUMBER {
        return Err(Rejected::BadNumber);
    }
    if !is_iso_utc(&env.phat_luc) {
        return Err(Rejected::BadIssuedAt);
    }
    Ok((
        kid,
        Release {
            number: env.so,
            issued_at: env.phat_luc,
            groups: env.nhom,
            entries: env.muc,
        },
    ))
}

/// Dạng ISO 8601 UTC, tối đa 3 chữ số giây lẻ (khớp `ISO_UTC` ở `admin/ky/dinh-dang.ts`).
fn is_iso_utc(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 20 && !(22..=24).contains(&b.len()) {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    let fixed = b[4] == b'-'
        && b[7] == b'-'
        && b[10] == b'T'
        && b[13] == b':'
        && b[16] == b':'
        && b[b.len() - 1] == b'Z';
    let base =
        digits(0..4) && digits(5..7) && digits(8..10) && digits(11..13) && digits(14..16) && digits(17..19);
    let frac = b.len() == 20 || (b[19] == b'.' && digits(20..b.len() - 1));
    fixed && base && frac
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};

    const VECTORS: &str = include_str!("../tests/danh-ba-ky-vectors.json");

    fn err_name(e: Rejected) -> &'static str {
        match e {
            Rejected::TooLarge => "too-large",
            Rejected::Malformed => "malformed",
            Rejected::BadSignature => "bad-signature",
            Rejected::InvalidJson => "invalid-json",
            Rejected::WrongProduct => "wrong-product",
            Rejected::WrongKind => "wrong-kind",
            Rejected::UnsupportedFormat => "unsupported-format",
            Rejected::BadNumber => "bad-number",
            Rejected::BadIssuedAt => "bad-issued-at",
            Rejected::BadContent | Rejected::Rollback | Rejected::Storage => "khac",
        }
    }

    /// Mọi ca do Worker ký (`admin/test/ky.test.ts`) phải ra đúng kết quả ở lõi Rust: hai bên cùng một byte, cùng một luật.
    #[test]
    fn vector_chung_voi_worker() {
        let v: Value = serde_json::from_str(VECTORS).unwrap();
        let pk = URL_SAFE_NO_PAD
            .decode(v["khoa_cong_khai"].as_str().unwrap())
            .unwrap();
        let pk: [u8; 32] = pk.try_into().unwrap();
        let keys: [PinnedKey; 1] = [("khoa-thu", pk)];
        let cases = v["ca"].as_array().unwrap();
        assert!(cases.len() >= 9);
        for c in cases {
            let name = c["ten"].as_str().unwrap();
            let bin = STANDARD.decode(c["bin"].as_str().unwrap()).unwrap();
            let got = verify(&bin, &keys);
            match c["ket"].as_str().unwrap() {
                "ok" => {
                    let (kid, r) = got.unwrap_or_else(|e| panic!("{name}: {e}"));
                    assert_eq!(kid, "khoa-thu", "{name}");
                    assert_eq!(r.number, c["so"].as_u64().unwrap(), "{name}");
                    assert_eq!(r.entries.len(), 1, "{name}");
                    // Bản Worker ký hợp lệ cũng phải qua lược đồ của app.
                    let d = content::parse(r).unwrap_or_else(|e| panic!("{name}: {e}"));
                    assert_eq!(d.entries[0].khoa, "m1", "{name}");
                }
                want => assert_eq!(err_name(got.unwrap_err()), want, "{name}"),
            }
        }
    }

    #[test]
    fn qua_lon_bi_chan_truoc_khi_kiem_chu_ky() {
        let big = vec![0u8; SIGNATURE_BYTES + MAX_JSON_BYTES + 1];
        assert_eq!(verify(&big, &[]).unwrap_err(), Rejected::TooLarge);
    }

    #[test]
    fn khong_co_khoa_ghim_thi_tu_choi() {
        let v: Value = serde_json::from_str(VECTORS).unwrap();
        let bin = STANDARD.decode(v["ca"][0]["bin"].as_str().unwrap()).unwrap();
        assert_eq!(verify(&bin, &[]).unwrap_err(), Rejected::BadSignature);
    }
}
