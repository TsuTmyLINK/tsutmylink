//! Bản kê phiên bản có chữ ký (`APP_INTEGRITY.md` mục 2.1, 2.1.1, 2.6) và phép kiểm.
//!
//! `versions.json.sig` là JWS payload tách: `<b64url(header)>..<b64url(chữ ký)>`, header
//! `{"alg":"EdDSA","kid":"tsu-versions-2026b"}`. Chữ ký phủ `b64url(header) + "." + b64url(đúng các byte đã tải)` -
//! không phân tích hay chuẩn hoá gì trước khi chữ ký đứng vững.
//!
//! Thứ tự, mỗi bước sai ⇒ bỏ bản kê (KHÔNG BAO GIỜ là lý do khoá người dùng): giới hạn cỡ ⇒ `.sig` đúng ba phần, phần
//! giữa rỗng ⇒ `alg == "EdDSA"`, không `crit`, `kid` đã ghim, chữ ký 64 byte ⇒ Ed25519 `verify_strict` ⇒ rồi mới đọc
//! JSON ⇒ `v == 1`, `issued_at < expires_at <= issued_at + 7 ngày`, `now < expires_at`, `issued_at >=` bản đã đệm
//! (chống phát lại bản kê cũ).
//!
//! Mục sản phẩm đọc LỎNG từ JSON: một mục lạ của sản phẩm KHÁC (kiểu sai, trường mới) không được làm hỏng cả bản kê,
//! và trường mới (`recent` từ v2.1.0) không bị từ chối.

use super::keys::{self, PinnedKey};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use serde_json::Value;

/// Bản kê lớn nhất được nhận.
pub const MAX_MANIFEST_BYTES: usize = 256 * 1024;
/// `.sig` lớn nhất được nhận.
pub const MAX_SIGNATURE_BYTES: usize = 1024;
/// `expires_at - issued_at` không được vượt (mục 2.1).
pub const MAX_WINDOW_SECS: i64 = 7 * 24 * 60 * 60;
/// Thuật toán header duy nhất được nhận.
pub const ALG: &str = "EdDSA";
/// `recent` tối đa 10 mục (mục 2.6); đọc thêm cũng không đổi mức huy hiệu, nên cắt để giới hạn công việc.
const MAX_RECENT: usize = 10;

/// Bản kê đã kiểm chữ ký và ngày.
#[derive(Debug, Clone, PartialEq)]
pub struct Manifest {
    /// Thời điểm ký (giây Unix).
    pub issued_at: i64,
    /// Hết hạn (giây Unix), ≤ `issued_at` + 7 ngày.
    pub expires_at: i64,
    products: serde_json::Map<String, Value>,
}

/// Một kênh của một sản phẩm, đọc lỏng: trường sai kiểu coi như không có.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ChannelEntry {
    /// Phiên bản mới nhất trên kênh.
    pub latest: Option<String>,
    /// Trang cập nhật của kênh.
    pub url: Option<String>,
    /// `None` = bản kê chưa có trường `recent` (khác với danh sách rỗng).
    pub recent: Option<Vec<String>>,
    /// `platforms.<nền tảng>` (mục 2.1.1), theo thứ tự trong bản kê.
    pub platforms: Vec<(String, PlatformEntry)>,
}

/// `platforms.<nền tảng>` của một kênh (mục 2.1.1).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct PlatformEntry {
    /// Phiên bản mới nhất của nền tảng.
    pub latest: Option<String>,
    /// Trang cập nhật riêng của nền tảng (thay `url` cấp kênh).
    pub url: Option<String>,
    /// Các bản đã tải được của nền tảng, giảm dần.
    pub recent: Option<Vec<String>>,
    /// Nền tảng tạm dừng phát hành: `latest` không được nâng.
    pub paused: bool,
}

impl ChannelEntry {
    /// Mục của nền tảng `name`, nếu có.
    #[must_use]
    pub fn platform(&self, name: &str) -> Option<&PlatformEntry> {
        self.platforms.iter().find(|(n, _)| n == name).map(|(_, p)| p)
    }
}

impl Manifest {
    /// Mục của `product` trên `channel`, nếu cả hai có mặt.
    #[must_use]
    pub fn channel(&self, product: &str, channel: &str) -> Option<ChannelEntry> {
        let entry = self
            .products
            .get(product)?
            .get("channels")?
            .get(channel)?
            .as_object()?;
        let platforms = entry
            .get("platforms")
            .and_then(Value::as_object)
            .map(|m| {
                m.iter()
                    .filter_map(|(name, p)| {
                        let p = p.as_object()?;
                        Some((
                            name.clone(),
                            PlatformEntry {
                                latest: str_field(p, "latest"),
                                url: str_field(p, "url"),
                                recent: recent_field(p),
                                paused: p.get("paused").and_then(Value::as_bool).unwrap_or(false),
                            },
                        ))
                    })
                    .collect()
            })
            .unwrap_or_default();
        Some(ChannelEntry {
            latest: str_field(entry, "latest"),
            url: str_field(entry, "url"),
            recent: recent_field(entry),
            platforms,
        })
    }
}

fn str_field(m: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    m.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// `recent` là mảng chuỗi; sai kiểu ⇒ coi như không có (⇒ huy hiệu vàng, mục 2.6). Phần tử không phải chuỗi bị bỏ.
fn recent_field(m: &serde_json::Map<String, Value>) -> Option<Vec<String>> {
    let arr = m.get("recent")?.as_array()?;
    Some(
        arr.iter()
            .filter_map(Value::as_str)
            .take(MAX_RECENT)
            .map(str::to_owned)
            .collect(),
    )
}

/// Vì sao bản kê bị bỏ. Không bao giờ là lý do khoá người dùng.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Rejected {
    /// Bản kê hoặc chữ ký lớn hơn cho phép.
    #[error("bản kê hoặc chữ ký lớn hơn cho phép")]
    TooLarge,
    /// Chữ ký không phải JWS tách.
    #[error("chữ ký không phải JWS tách")]
    MalformedSignature,
    /// Header chữ ký dùng thuật toán khác EdDSA.
    #[error("header chữ ký dùng thuật toán khác EdDSA")]
    WrongAlgorithm,
    /// Header chữ ký có phần mở rộng bắt buộc (crit).
    #[error("header chữ ký có phần mở rộng bắt buộc (crit)")]
    CriticalHeader,
    /// Kid của chữ ký không được ghim trong bản dựng này.
    #[error("kid của chữ ký không được ghim trong bản dựng này")]
    UnknownKey,
    /// Chữ ký không hợp lệ.
    #[error("chữ ký không hợp lệ")]
    BadSignature,
    /// Bản kê không phải JSON hợp lệ.
    #[error("bản kê không phải JSON hợp lệ")]
    InvalidJson,
    /// Phiên bản định dạng bản kê không được hỗ trợ.
    #[error("phiên bản định dạng bản kê không được hỗ trợ")]
    UnsupportedFormat,
    /// Cửa sổ hiệu lực rỗng hoặc dài hơn 7 ngày.
    #[error("cửa sổ hiệu lực rỗng hoặc dài hơn 7 ngày")]
    BadWindow,
    /// Bản kê đã hết hạn.
    #[error("bản kê đã hết hạn")]
    Expired,
    /// Bản kê cũ hơn bản đã đệm.
    #[error("bản kê cũ hơn bản đã đệm")]
    Replayed,
}

#[derive(Deserialize)]
struct Header {
    alg: Option<String>,
    kid: Option<String>,
    crit: Option<Value>,
}

#[derive(Deserialize)]
struct Envelope {
    v: u32,
    issued_at: i64,
    expires_at: i64,
    #[serde(default)]
    products: Option<serde_json::Map<String, Value>>,
}

/// Kiểm `signature` trên `manifest` bằng `keys`, rồi kiểm ngày.
///
/// `now` là giây Unix. `cached_issued_at` là `issued_at` của bản kê đã đệm (nếu có) - bản tải mới không được lùi.
pub fn verify(
    manifest: &[u8],
    signature: &[u8],
    now: i64,
    cached_issued_at: Option<i64>,
    keys: &[PinnedKey],
) -> Result<Manifest, Rejected> {
    if manifest.len() > MAX_MANIFEST_BYTES || signature.len() > MAX_SIGNATURE_BYTES {
        return Err(Rejected::TooLarge);
    }
    verify_signature(manifest, signature, keys)?;

    // Đã có chữ ký của tsumind.com: từ đây tin byte là của máy chủ, nhưng vẫn kiểm cửa sổ và độ mới.
    let env: Envelope = serde_json::from_slice(manifest).map_err(|_| Rejected::InvalidJson)?;
    if env.v != 1 {
        return Err(Rejected::UnsupportedFormat);
    }
    let window = env.expires_at.saturating_sub(env.issued_at);
    if window <= 0 || window > MAX_WINDOW_SECS {
        return Err(Rejected::BadWindow);
    }
    if now >= env.expires_at {
        return Err(Rejected::Expired);
    }
    if cached_issued_at.is_some_and(|cached| env.issued_at < cached) {
        return Err(Rejected::Replayed);
    }
    Ok(Manifest {
        issued_at: env.issued_at,
        expires_at: env.expires_at,
        products: env.products.unwrap_or_default(),
    })
}

pub(super) fn verify_signature(
    manifest: &[u8],
    signature: &[u8],
    keys: &[PinnedKey],
) -> Result<(), Rejected> {
    let text = std::str::from_utf8(signature).map_err(|_| Rejected::MalformedSignature)?;
    // Dòng mới ở cuối là độ lỏng duy nhất cho phép (tệp lưu tay).
    let text = text.trim_end_matches(['\n', '\r']);
    let mut parts = text.split('.');
    let (Some(header_b64), Some(""), Some(sig_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(Rejected::MalformedSignature);
    };

    let header_json = B64.decode(header_b64).map_err(|_| Rejected::MalformedSignature)?;
    let header: Header = serde_json::from_slice(&header_json).map_err(|_| Rejected::MalformedSignature)?;
    if header.alg.as_deref() != Some(ALG) {
        return Err(Rejected::WrongAlgorithm);
    }
    if header.crit.is_some() {
        return Err(Rejected::CriticalHeader);
    }
    let key = header
        .kid
        .as_deref()
        .and_then(|kid| keys::find(keys, kid))
        .ok_or(Rejected::UnknownKey)?;
    let key = VerifyingKey::from_bytes(key).map_err(|_| Rejected::UnknownKey)?;

    let sig = B64.decode(sig_b64).map_err(|_| Rejected::MalformedSignature)?;
    let sig: [u8; 64] = sig.try_into().map_err(|_| Rejected::MalformedSignature)?;
    let sig = Signature::from_bytes(&sig);

    // Đoạn header đúng như đã nhận, không mã hoá lại.
    let mut input = String::with_capacity(header_b64.len() + 1 + manifest.len() * 4 / 3 + 4);
    input.push_str(header_b64);
    input.push('.');
    B64.encode_string(manifest, &mut input);

    key.verify_strict(input.as_bytes(), &sig)
        .map_err(|_| Rejected::BadSignature)
}
