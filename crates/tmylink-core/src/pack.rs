//! Gói cấu hình đơn vị `.tmypack` v1 (ADR-0005, đặc tả `docs/GOI_CAU_HINH.md`).
//!
//! Tệp là một phong bì JSON `{format, version, alg, key, payload, sig}`. `payload` là base64url (không đệm) của JSON
//! **chuẩn hoá** ([`Payload`] tuần tự hoá bằng `serde_json::to_vec`: thứ tự trường cố định, không khoảng trắng, chỉ
//! thoát ký tự bắt buộc). Chữ ký Ed25519 (kiểm `verify_strict`) phủ `DOMAIN || payload`, nên không có cách nào đổi
//! một byte mà chữ ký còn đúng. Bộ đọc từ chối: tệp quá lớn, trường lạ/thiếu/trùng, `format`/`version`/`alg` khác,
//! payload không chuẩn hoá, sai chữ ký, nội dung sai ràng buộc. Hạn hiệu lực, ghim khoá, chống nhảy lùi phiên bản do
//! [`crate::Store::check_pack`] quyết (cần trạng thái của thiết bị).
//!
//! Module này không dùng mạng, không dùng CSDL: an toàn cho fuzz (`fuzz/fuzz_targets/pack_read.rs`).

use std::collections::HashSet;
use std::fmt;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
pub use ed25519_dalek::SigningKey;
use ed25519_dalek::pkcs8::{DecodePrivateKey, EncodePrivateKey};
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
pub use zeroize::Zeroizing;

use crate::error::{Error, Result};
use crate::model::check_https_url;

/// Giá trị trường `format`.
pub const FORMAT: &str = "tmypack";
/// Phiên bản định dạng cao nhất bản này đọc/ghi. v2 (ADR-0007 mục 3) thêm `private_targets`; gói không dùng trường mới
/// vẫn ghi `version: 1` để app cũ đọc được, app cũ từ chối gói v2.
pub const VERSION: u32 = 2;
/// Phiên bản định dạng thấp nhất bản này đọc.
pub const MIN_VERSION: u32 = 1;
/// Thuật toán chữ ký (tên chuẩn, phân biệt hoa thường).
pub const ALG: &str = "Ed25519";
/// Tiền tố tách miền của thông điệp được ký: chữ ký gói không dùng lại được cho mục đích khác (và ngược lại).
pub const DOMAIN: &[u8] = b"tmypack/v1/Ed25519\n";
/// Kích thước tệp tối đa (byte) - kiểm TRƯỚC khi phân tích JSON (THREAT_MODEL T5).
pub const MAX_FILE_BYTES: usize = 1024 * 1024;
/// Số nhóm tối đa.
pub const MAX_GROUPS: usize = 200;
/// Số hệ thống tối đa.
pub const MAX_SYSTEMS: usize = 2000;
/// Số khoá ký được uỷ quyền tối đa (khoá hiện hành + khoá kế nhiệm khi xoay).
pub const MAX_SIGNERS: usize = 3;
/// Số máy chủ phụ tối đa mỗi hệ thống được phép theo chuyển hướng khi giám sát.
pub const MAX_MONITOR_HOSTS: usize = 8;
/// Thời hạn hiệu lực dài nhất của một gói: 400 ngày (buộc đơn vị phát hành lại ít nhất mỗi năm).
pub const MAX_VALIDITY_MS: i64 = 400 * 24 * 3600 * 1000;
/// Số thứ tự lớn nhất (giữ trong phạm vi số nguyên chính xác của JSON/JavaScript).
pub const MAX_SERIAL: u64 = (1 << 53) - 1;

/// Lý do gói bị từ chối - mã ổn định cho giao diện ([`PackError::code`]).
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum PackError {
    /// Tệp lớn hơn [`MAX_FILE_BYTES`].
    #[error("tệp gói quá lớn")]
    TooLarge,
    /// Không phải phong bì `.tmypack` hợp lệ (JSON hỏng, trường lạ/thiếu/trùng).
    #[error("tệp không phải gói cấu hình")]
    Malformed,
    /// `format`/`version`/`alg` không phải giá trị bản này hỗ trợ.
    #[error("định dạng gói không được hỗ trợ")]
    Unsupported,
    /// Khoá công khai hoặc chữ ký sai độ dài/mã hoá, hoặc khoá yếu.
    #[error("khoá hoặc chữ ký không hợp lệ")]
    BadKey,
    /// Chữ ký không khớp nội dung.
    #[error("sai chữ ký")]
    BadSignature,
    /// Payload không ở dạng chuẩn hoá (thứ tự trường, khoảng trắng, cách thoát ký tự).
    #[error("nội dung gói không ở dạng chuẩn hoá")]
    NotCanonical,
    /// Một trường nội dung sai ràng buộc.
    #[error("trường {0} của gói không hợp lệ")]
    Invalid(&'static str),
    /// Khoá ký không nằm trong danh sách khoá đã ghim cho gói này.
    #[error("gói ký bằng khoá chưa được tin cậy")]
    UntrustedKey,
    /// Lần cài đầu: vân tay người dùng xác nhận không khớp khoá ký.
    #[error("vân tay khoá không khớp")]
    FingerprintMismatch,
    /// Số thứ tự thấp hơn bản đã cài (tấn công nhảy lùi phiên bản).
    #[error("gói cũ hơn bản đã cài ({installed} > {offered})")]
    Rollback {
        /// Số thứ tự đã cài.
        installed: u64,
        /// Số thứ tự của gói đưa vào.
        offered: u64,
    },
    /// Cùng số thứ tự với bản đã cài nhưng nội dung khác (khoá ký bị lạm dụng hoặc phát hành nhầm).
    #[error("cùng số thứ tự nhưng nội dung khác bản đã cài")]
    Equivocation,
    /// Đã quá hạn hiệu lực.
    #[error("gói đã hết hạn")]
    Expired,
    /// Thời điểm phát hành ở tương lai (quá dung sai lệch giờ).
    #[error("gói chưa tới thời điểm hiệu lực")]
    NotYetValid,
    /// Thiết bị chưa cài gói này.
    #[error("chưa cài gói")]
    NotInstalled,
    /// `private_targets` khai dải rộng hơn `/24` (IPv4) hoặc `/64` (IPv6) - cả gói bị từ chối, không cắt bớt (ADR-0007).
    #[error("gói xin kiểm dải địa chỉ nội bộ quá rộng")]
    PrivateRangeTooWide,
}

impl PackError {
    /// Mã lỗi ổn định (ARB).
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::TooLarge => "pack.too_large",
            Self::Malformed => "pack.malformed",
            Self::Unsupported => "pack.unsupported",
            Self::BadKey => "pack.bad_key",
            Self::BadSignature => "pack.bad_signature",
            Self::NotCanonical => "pack.not_canonical",
            Self::Invalid(_) => "pack.invalid",
            Self::UntrustedKey => "pack.untrusted_key",
            Self::FingerprintMismatch => "pack.fingerprint_mismatch",
            Self::Rollback { .. } => "pack.rollback",
            Self::Equivocation => "pack.equivocation",
            Self::Expired => "pack.expired",
            Self::NotYetValid => "pack.not_yet_valid",
            Self::NotInstalled => "pack.not_installed",
            Self::PrivateRangeTooWide => "pack.private_range_too_wide",
        }
    }
}

impl From<PackError> for Error {
    fn from(e: PackError) -> Self {
        Self::Pack(e)
    }
}

/// Phong bì trên đĩa. Thứ tự trường khi ghi cố định như khai báo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    format: String,
    version: u32,
    alg: String,
    key: String,
    payload: String,
    sig: String,
}

/// Nội dung được ký. **Thứ tự trường là một phần của định dạng** (dạng chuẩn hoá) - không đổi trong v1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Payload {
    /// Mã gói: `[a-z0-9][a-z0-9.-]{2,63}`, gợi ý dạng tên miền đảo (`vn.angiang.nuicam`).
    pub pack_id: String,
    /// Số thứ tự phát hành, tăng nghiêm ngặt mỗi lần phát hành (1..=2^53-1).
    pub serial: u64,
    /// Thời điểm phát hành (mili giây Unix).
    pub issued_ms: i64,
    /// Hết hiệu lực (mili giây Unix), `issued_ms < expires_ms <= issued_ms + 400 ngày`.
    pub expires_ms: i64,
    /// Tên đơn vị/người phát hành hiển thị cho người dùng.
    pub publisher: String,
    /// Khoá công khai (base64url) được phép ký các bản KẾ TIẾP của gói này - thay toàn bộ danh sách đã ghim (xoay
    /// khoá, thu hồi khoá: ADR-0005 mục 3).
    pub signers: Vec<String>,
    /// Đơn vị.
    pub unit: PackUnit,
    /// Nhóm, theo thứ tự hiển thị.
    pub groups: Vec<PackGroup>,
    /// Hệ thống, theo thứ tự hiển thị.
    pub systems: Vec<PackSystem>,
    /// (v2) Địa chỉ trong mạng nội bộ gói xin quyền kiểm: tên máy chủ cụ thể hoặc dải riêng hẹp (IPv4 >= `/24`, IPv6 >=
    /// `/64`), tối đa 16 mục ([`crate::netrange`]). Chỉ có hiệu lực khi người dùng xác nhận ở màn đối chiếu gói.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub private_targets: Vec<String>,
}

/// Đơn vị trong gói.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackUnit {
    /// Tên đơn vị.
    pub name: String,
    /// Mã đơn vị hành chính (nếu có).
    pub code: String,
    /// Tỉnh/thành.
    pub province: String,
}

/// Nhóm trong gói.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackGroup {
    /// Khoá ổn định trong gói (`[a-z0-9-]{1,64}`) - quyết định mã bản ghi.
    pub key: String,
    /// Tên nhóm.
    pub name: String,
    /// Tên biểu tượng.
    pub icon: String,
}

/// Hệ thống trong gói.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackSystem {
    /// Khoá ổn định trong gói (`[a-z0-9-]{1,64}`).
    pub key: String,
    /// Khoá nhóm (phải có trong `groups`), `None` = không nhóm.
    pub group: Option<String>,
    /// Tên hiển thị.
    pub name: String,
    /// Địa chỉ `https://`.
    pub url: String,
    /// Mô tả.
    pub description: String,
    /// Đăng nhập qua SSO.
    pub sso: bool,
    /// Gợi ý bật giám sát khi cài lần đầu (người dùng tắt/bật được, gói sau không ghi đè).
    pub monitor: bool,
    /// Máy chủ khác được phép theo khi giám sát gặp chuyển hướng (vd. máy chủ SSO).
    pub monitor_hosts: Vec<String>,
}

/// Vân tay khoá công khai: 16 byte đầu SHA-256 của khoá, hex hoa, nhóm 4 ký tự (`ABCD-EF01-...`, 8 nhóm).
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Fingerprint(String);

impl Fingerprint {
    /// Vân tay của khoá công khai thô 32 byte.
    #[must_use]
    pub fn of(key: &VerifyingKey) -> Self {
        let d = Sha256::digest(key.as_bytes());
        let hex: Vec<String> = d[..16].chunks(2).map(|c| hex(c).to_ascii_uppercase()).collect();
        Self(hex.join("-"))
    }

    /// Chuỗi hiển thị.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// So với chuỗi người dùng nhập/đọc lại: bỏ khoảng trắng, gạch, không phân biệt hoa thường.
    #[must_use]
    pub fn matches(&self, typed: &str) -> bool {
        let norm = |s: &str| -> String {
            s.chars()
                .filter(|c| !c.is_whitespace() && *c != '-')
                .map(|c| c.to_ascii_uppercase())
                .collect()
        };
        !typed.trim().is_empty() && norm(&self.0) == norm(typed)
    }
}

impl fmt::Display for Fingerprint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Gói đã kiểm chữ ký + ràng buộc nội dung (CHƯA kiểm hạn, ghim khoá, phiên bản - xem [`crate::Store::check_pack`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedPack {
    payload: Payload,
    signer: VerifyingKey,
    digest: String,
}

impl VerifiedPack {
    /// Nội dung.
    #[must_use]
    pub fn payload(&self) -> &Payload {
        &self.payload
    }

    /// Khoá đã ký gói (base64url).
    #[must_use]
    pub fn signer(&self) -> String {
        B64.encode(self.signer.as_bytes())
    }

    /// Vân tay khoá đã ký - hiển thị để người dùng đối chiếu với văn bản của đơn vị khi cài lần đầu.
    #[must_use]
    pub fn fingerprint(&self) -> Fingerprint {
        Fingerprint::of(&self.signer)
    }

    /// SHA-256 (hex thường) của payload chuẩn hoá - nhận diện đúng một bản phát hành.
    #[must_use]
    pub fn digest(&self) -> &str {
        &self.digest
    }
}

/// Đọc + kiểm một tệp `.tmypack`.
pub fn read(bytes: &[u8]) -> Result<VerifiedPack, PackError> {
    if bytes.len() > MAX_FILE_BYTES {
        return Err(PackError::TooLarge);
    }
    let env: Envelope = serde_json::from_slice(bytes).map_err(|_| PackError::Malformed)?;
    if env.format != FORMAT || !(MIN_VERSION..=VERSION).contains(&env.version) || env.alg != ALG {
        return Err(PackError::Unsupported);
    }
    let signer = decode_key(&env.key)?;
    let sig = decode_fixed::<64>(&env.sig).ok_or(PackError::BadKey)?;
    let sig = Signature::from_bytes(&sig);
    let raw = B64
        .decode(env.payload.as_bytes())
        .map_err(|_| PackError::Malformed)?;
    signer
        .verify_strict(&signed_message(&raw), &sig)
        .map_err(|_| PackError::BadSignature)?;
    // Chỉ phân tích nội dung SAU khi chữ ký đúng: dữ liệu của kẻ tấn công không chạm bộ đọc nội dung trừ khi có khoá.
    let payload: Payload = serde_json::from_slice(&raw).map_err(|_| PackError::Malformed)?;
    if serde_json::to_vec(&payload).map_err(|_| PackError::Malformed)? != raw {
        return Err(PackError::NotCanonical);
    }
    // Trường v2 trong phong bì v1: không nhận (phong bì không được ký, nhưng app cũ phải từ chối gói dùng trường mới).
    if env.version < 2 && !payload.private_targets.is_empty() {
        return Err(PackError::Unsupported);
    }
    validate(&payload)?;
    Ok(VerifiedPack {
        payload,
        signer,
        digest: hex(&Sha256::digest(&raw)),
    })
}

/// Ký `payload` (kiểm ràng buộc trước) và trả về tệp `.tmypack` (JSON thụt lề, kết thúc bằng xuống dòng).
pub fn sign(payload: &Payload, key: &SigningKey) -> Result<Vec<u8>, PackError> {
    validate(payload)?;
    let raw = serde_json::to_vec(payload).map_err(|_| PackError::Malformed)?;
    let version = if payload.private_targets.is_empty() {
        MIN_VERSION
    } else {
        VERSION
    };
    Ok(envelope_bytes(&raw, key, version))
}

/// Ký một payload THÔ bất kỳ (không kiểm) - chỉ cho đích fuzz `pack_payload` vượt qua bước chữ ký.
#[doc(hidden)]
#[must_use]
pub fn sign_raw_for_fuzz(raw: &[u8], key: &SigningKey) -> Vec<u8> {
    envelope_bytes(raw, key, VERSION)
}

fn envelope_bytes(raw: &[u8], key: &SigningKey, version: u32) -> Vec<u8> {
    let sig = key.sign(&signed_message(raw));
    let env = Envelope {
        format: FORMAT.to_owned(),
        version,
        alg: ALG.to_owned(),
        key: B64.encode(key.verifying_key().as_bytes()),
        payload: B64.encode(raw),
        sig: B64.encode(sig.to_bytes()),
    };
    // Phong bì chỉ gồm chuỗi ASCII + số: tuần tự hoá không thể lỗi.
    let mut out = serde_json::to_vec_pretty(&env).unwrap_or_default();
    out.push(b'\n');
    out
}

/// Sinh khoá ký mới từ bộ sinh ngẫu nhiên của hệ điều hành.
pub fn generate_key() -> Result<SigningKey> {
    let mut seed = Zeroizing::new([0u8; 32]);
    getrandom::fill(seed.as_mut()).map_err(|_| Error::KeyUnavailable)?;
    Ok(SigningKey::from_bytes(&seed))
}

/// Khoá ký ra PEM PKCS#8 (`-----BEGIN PRIVATE KEY-----`). Chuỗi tự xoá khi giải phóng.
pub fn key_to_pem(key: &SigningKey) -> Result<Zeroizing<String>, PackError> {
    key.to_pkcs8_pem(ed25519_dalek::pkcs8::spki::der::pem::LineEnding::LF)
        .map_err(|_| PackError::BadKey)
}

/// Đọc khoá ký từ PEM PKCS#8.
pub fn key_from_pem(pem: &str) -> Result<SigningKey, PackError> {
    SigningKey::from_pkcs8_pem(pem.trim()).map_err(|_| PackError::BadKey)
}

/// Khoá công khai dạng base64url (giá trị dùng trong `signers`).
#[must_use]
pub fn public_key_b64(key: &SigningKey) -> String {
    B64.encode(key.verifying_key().as_bytes())
}

/// Vân tay của khoá công khai dạng base64url.
pub fn fingerprint_of(key_b64: &str) -> Result<Fingerprint, PackError> {
    decode_key(key_b64).map(|k| Fingerprint::of(&k))
}

fn signed_message(payload: &[u8]) -> Vec<u8> {
    let mut m = Vec::with_capacity(DOMAIN.len() + payload.len());
    m.extend_from_slice(DOMAIN);
    m.extend_from_slice(payload);
    m
}

fn decode_fixed<const N: usize>(s: &str) -> Option<[u8; N]> {
    let v = B64.decode(s.as_bytes()).ok()?;
    <[u8; N]>::try_from(v.as_slice()).ok()
}

fn decode_key(s: &str) -> Result<VerifyingKey, PackError> {
    let b = decode_fixed::<32>(s).ok_or(PackError::BadKey)?;
    let k = VerifyingKey::from_bytes(&b).map_err(|_| PackError::BadKey)?;
    // Khoá bậc nhỏ ký được cho mọi thông điệp với chữ ký "đúng" - không bao giờ nhận.
    if k.is_weak() {
        return Err(PackError::BadKey);
    }
    Ok(k)
}

fn hex(b: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(b.len() * 2);
    for x in b {
        s.push(char::from(DIGITS[usize::from(x >> 4)]));
        s.push(char::from(DIGITS[usize::from(x & 0x0f)]));
    }
    s
}

/// Kiểm ràng buộc nội dung (không phụ thuộc thời gian/thiết bị).
pub fn validate(p: &Payload) -> Result<(), PackError> {
    use PackError::Invalid as Bad;
    if !is_pack_id(&p.pack_id) {
        return Err(Bad("pack_id"));
    }
    if p.serial == 0 || p.serial > MAX_SERIAL {
        return Err(Bad("serial"));
    }
    if p.issued_ms <= 0
        || p.expires_ms <= p.issued_ms
        || p.expires_ms.saturating_sub(p.issued_ms) > MAX_VALIDITY_MS
    {
        return Err(Bad("expires_ms"));
    }
    text(&p.publisher, 200, true, "publisher")?;
    if p.signers.is_empty() || p.signers.len() > MAX_SIGNERS {
        return Err(Bad("signers"));
    }
    let mut seen = HashSet::new();
    for s in &p.signers {
        decode_key(s).map_err(|_| Bad("signers"))?;
        // Chỉ nhận dạng mã hoá chuẩn (đúng 43 ký tự, không đệm) để so khớp chuỗi là so khớp khoá.
        if !seen.insert(s.as_str()) || s.len() != 43 {
            return Err(Bad("signers"));
        }
    }
    text(&p.unit.name, 200, true, "unit.name")?;
    text(&p.unit.code, 100, false, "unit.code")?;
    text(&p.unit.province, 100, false, "unit.province")?;
    if p.groups.len() > MAX_GROUPS {
        return Err(Bad("groups"));
    }
    if p.systems.len() > MAX_SYSTEMS {
        return Err(Bad("systems"));
    }
    let mut groups = HashSet::new();
    for g in &p.groups {
        if !is_item_key(&g.key) || !groups.insert(g.key.as_str()) {
            return Err(Bad("groups.key"));
        }
        text(&g.name, 200, true, "groups.name")?;
        text(&g.icon, 100, false, "groups.icon")?;
    }
    let mut systems = HashSet::new();
    for s in &p.systems {
        if !is_item_key(&s.key) || !systems.insert(s.key.as_str()) {
            return Err(Bad("systems.key"));
        }
        if let Some(g) = &s.group
            && !groups.contains(g.as_str())
        {
            return Err(Bad("systems.group"));
        }
        text(&s.name, 200, true, "systems.name")?;
        if s.url.chars().count() > 2048 || check_https_url(&s.url).is_err() {
            return Err(Bad("systems.url"));
        }
        text(&s.description, 4000, false, "systems.description")?;
        if s.monitor_hosts.len() > MAX_MONITOR_HOSTS || !s.monitor_hosts.iter().all(|h| is_host(h)) {
            return Err(Bad("systems.monitor_hosts"));
        }
    }
    crate::netrange::check_targets(&p.private_targets).map_err(|e| match e {
        crate::netrange::TargetError::TooWide => PackError::PrivateRangeTooWide,
        crate::netrange::TargetError::Invalid => Bad("private_targets"),
    })?;
    Ok(())
}

/// Chuỗi hiển thị: NFC sẵn (để dạng ký và dạng lưu trùng nhau), không ký tự điều khiển, giới hạn độ dài.
fn text(s: &str, max: usize, required: bool, field: &'static str) -> Result<(), PackError> {
    use unicode_normalization::{IsNormalized, is_nfc_quick};
    let ok = s.chars().count() <= max
        && (!required || !s.trim().is_empty())
        && !s.chars().any(char::is_control)
        && is_nfc_quick(s.chars()) == IsNormalized::Yes;
    if ok {
        Ok(())
    } else {
        Err(PackError::Invalid(field))
    }
}

fn is_pack_id(s: &str) -> bool {
    let b = s.as_bytes();
    (3..=64).contains(&b.len())
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'-'))
        && !s.ends_with(['.', '-'])
        && !s.contains("..")
}

fn is_item_key(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Tên máy chủ chữ thường: nhãn `[a-z0-9-]{1,63}` cách nhau bởi `.`, ít nhất hai nhãn, tổng <= 253; không địa chỉ IP
/// thuần số (giám sát chỉ đi theo tên miền đã khai báo).
#[must_use]
pub fn is_host(s: &str) -> bool {
    let labels: Vec<&str> = s.split('.').collect();
    s.len() <= 253
        && labels.len() >= 2
        && labels.iter().all(|l| {
            (1..=63).contains(&l.len())
                && l.bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
                && !l.starts_with('-')
                && !l.ends_with('-')
        })
        && !labels
            .last()
            .is_some_and(|tld| tld.bytes().all(|c| c.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_rules() {
        assert!(is_host("vpdt.angiang.gov.vn"));
        assert!(is_host("a-b.example"));
        for bad in [
            "localhost",
            "10.0.0.1",
            "Vpdt.angiang.gov.vn",
            "-a.vn",
            "a-.vn",
            "a..vn",
            "a.vn.",
            "a_b.vn",
            "",
        ] {
            assert!(!is_host(bad), "{bad}");
        }
    }

    #[test]
    fn id_rules() {
        assert!(is_pack_id("vn.angiang.nuicam"));
        assert!(is_pack_id("abc"));
        for bad in [
            "@danhba", "ab", "Abc", ".abc", "abc.", "a..b", "-ab", "abc-", "a b c",
        ] {
            assert!(!is_pack_id(bad), "{bad}");
        }
        assert!(is_item_key("bo-y-te"));
        assert!(!is_item_key(""));
        assert!(!is_item_key("Bo"));
        assert!(!is_item_key(&"a".repeat(65)));
    }

    #[test]
    fn fingerprint_format_and_match() {
        let k = SigningKey::from_bytes(&[7u8; 32]);
        let f = Fingerprint::of(&k.verifying_key());
        assert_eq!(f.as_str().len(), 39);
        assert_eq!(f.as_str().split('-').count(), 8);
        assert!(f.matches(&f.as_str().to_lowercase().replace('-', " ")));
        assert!(!f.matches(""));
        assert!(!f.matches("0000"));
        assert_eq!(f.to_string(), f.as_str());
        let b64 = public_key_b64(&k);
        assert_eq!(fingerprint_of(&b64), Ok(f));
        assert_eq!(fingerprint_of("xx"), Err(PackError::BadKey));
    }

    #[test]
    fn codes_are_stable_and_distinct() {
        let all = [
            PackError::TooLarge,
            PackError::Malformed,
            PackError::Unsupported,
            PackError::BadKey,
            PackError::BadSignature,
            PackError::NotCanonical,
            PackError::Invalid("x"),
            PackError::UntrustedKey,
            PackError::FingerprintMismatch,
            PackError::Rollback {
                installed: 2,
                offered: 1,
            },
            PackError::Equivocation,
            PackError::Expired,
            PackError::NotYetValid,
            PackError::NotInstalled,
        ];
        let codes: HashSet<&str> = all.iter().map(PackError::code).collect();
        assert_eq!(codes.len(), all.len());
        assert!(codes.iter().all(|c| c.starts_with("pack.")));
        let e: Error = PackError::Expired.into();
        assert_eq!(e.code(), "pack.expired");
    }
}
