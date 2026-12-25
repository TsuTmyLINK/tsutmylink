//! Bộ kiểm liên kết danh bạ (ADR-0014, ADR-0019 mục 2.4 điểm 6). Không phụ thuộc, không mạng: dùng trong lõi Rust của app
//! và biên dịch sang WASM cho trang quản trị + Worker ký. Test vector chung: `tests/vectors.json` (Rust, TypeScript, Dart).
//!
//! Ba mức, mức sau gồm mức trước:
//! - [`check_https`]: hình dạng tối thiểu (đồng bộ, gói cũ);
//! - [`check_openable`]: app mở được (người dùng lưu/nhập trên máy);
//! - [`check_publishable`]: được đưa vào danh bạ CÔNG KHAI (không địa chỉ IP, miền nội bộ, token trong tham số).

/// Lý do từ chối.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UrlError {
    /// Sai cú pháp hoặc app không mở.
    Format,
    /// Địa chỉ IP, máy cục bộ hoặc tên miền nội bộ.
    Private,
    /// Tham số giống token/mật khẩu/mã phiên.
    Secret,
}

/// Đuôi tên miền không công khai (RFC 2606, 6761, 6762, 8375 và đuôi mạng nội bộ hay gặp).
const PRIVATE_SUFFIXES: &[&str] = &[
    "local",
    "localhost",
    "localdomain",
    "internal",
    "intranet",
    "lan",
    "home",
    "corp",
    "private",
    "arpa",
    "test",
    "invalid",
    "example",
    "onion",
    "alt",
];

/// Dịch vụ DNS trỏ tên công khai về địa chỉ tuỳ ý (kể cả mạng nội bộ của người bấm). Danh sách chặn dạng đã biết; không
/// phân giải DNS nên không chặn được mọi miền kiểu này (tồn đọng ở THREAT_MODEL T44).
const REBIND_DOMAINS: &[&str] = &[
    "nip.io",
    "sslip.io",
    "xip.io",
    "localtest.me",
    "lvh.me",
    "traefik.me",
    "local-ip.co",
    "local-ip.sh",
    "localhost.direct",
    "vcap.me",
];

/// Tên tham số bị coi là bí mật khi trùng hẳn (đã giải mã `%`, chữ thường, chỉ giữ chữ và số).
const SECRET_PARAMS: &[&str] = &[
    "auth",
    "authorization",
    "key",
    "pwd",
    "pass",
    "matkhau",
    "sig",
    "session",
    "sessionid",
    "jsessionid",
    "phpsessid",
    "aspsessionid",
    "ticket",
    "otp",
    "jwt",
    "samlresponse",
];

/// Tên tham số bị coi là bí mật khi KẾT THÚC bằng một trong các từ này (`private_token`, `X-Amz-Signature`, `user.password`).
const SECRET_PARAM_SUFFIXES: &[&str] = &[
    "token",
    "secret",
    "password",
    "passwd",
    "signature",
    "apikey",
    "credential",
];

fn authority(url: &str) -> Option<&str> {
    url.strip_prefix("https://")?.split(['/', '?', '#']).next()
}

/// `https://<máy chủ>` không thông tin đăng nhập, không khoảng trắng/ký tự điều khiển.
pub fn check_https(url: &str) -> Result<(), UrlError> {
    let authority = authority(url).ok_or(UrlError::Format)?;
    let host = authority.rsplit_once(':').map_or(authority, |(h, port)| {
        if port.bytes().all(|b| b.is_ascii_digit()) && !port.is_empty() {
            h
        } else {
            authority
        }
    });
    let host_ok = !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        && !host.starts_with(['.', '-'])
        && !host.ends_with(['.', '-']);
    if !host_ok || authority.contains('@') || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(UrlError::Format);
    }
    Ok(())
}

/// Luật chặt khi NGƯỜI DÙNG lưu hoặc nhập liên kết - cùng luật với `allowedDirectoryLink` của app (ADR-0014).
pub fn check_openable(url: &str) -> Result<(), UrlError> {
    check_https(url)?;
    let authority = authority(url).ok_or(UrlError::Format)?;
    let (host, port) = authority.split_once(':').unwrap_or((authority, ""));
    let hidden = |c: char| matches!(c, '\\' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{feff}');
    let bad = url.chars().count() > 2048
        || url.chars().any(hidden)
        || host
            .split('.')
            .any(|l| l.is_empty() || l.to_ascii_lowercase().starts_with("xn--"))
        || (authority.contains(':') && !port.parse::<u16>().is_ok_and(|p| p > 0));
    if bad {
        return Err(UrlError::Format);
    }
    Ok(())
}

/// Luật của danh bạ công khai: [`check_openable`], tên miền công khai, không bí mật trong đường dẫn/tham số.
pub fn check_publishable(url: &str) -> Result<(), UrlError> {
    check_openable(url)?;
    let authority = authority(url).ok_or(UrlError::Format)?;
    let host = authority
        .split_once(':')
        .map_or(authority, |(h, _)| h)
        .to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').collect();
    if host.len() > 253
        || labels
            .iter()
            .any(|l| l.len() > 63 || l.starts_with('-') || l.ends_with('-'))
    {
        return Err(UrlError::Format);
    }
    // Đuôi công khai luôn là chữ cái ⇒ loại mọi cách viết IPv4 (thập phân, hex, bát phân, rút gọn); IPv6 đã trượt từ trên.
    let tld = labels.last().copied().unwrap_or_default();
    if labels.len() < 2
        || tld.len() < 2
        || !tld.bytes().all(|b| b.is_ascii_alphabetic())
        || PRIVATE_SUFFIXES.contains(&tld)
        || REBIND_DOMAINS
            .iter()
            .any(|d| host == *d || host.strip_suffix(d).is_some_and(|p| p.ends_with('.')))
    {
        return Err(UrlError::Private);
    }
    let after_authority = &url["https://".len() + authority.len()..];
    if after_authority.split(['?', '#', '&', ';', '/']).any(is_secret) {
        return Err(UrlError::Secret);
    }
    Ok(())
}

/// Một đoạn `tên=giá trị` (hoặc đoạn đường dẫn) có mang bí mật không; xét cả giá trị lồng đã mã hoá `%`.
fn is_secret(part: &str) -> bool {
    let mut text = part.to_ascii_lowercase();
    // Giải mã tối đa 3 lớp (`next=%252Fa%253Ftoken...`), mỗi lớp xét lại mọi đoạn con.
    for _ in 0..3 {
        let decoded = percent_decode(&text);
        if decoded.split(['?', '#', '&', ';', '/']).any(has_secret) {
            return true;
        }
        if decoded == text {
            break;
        }
        text = decoded;
    }
    false
}

fn has_secret(part: &str) -> bool {
    // JWT: ba phần, phần đầu là JSON mã hoá base64 (`{"` ⇒ `eyJ`).
    if part
        .split('=')
        .any(|v| v.starts_with("eyj") && v.matches('.').count() >= 2)
    {
        return true;
    }
    part.split_once('=').is_some_and(|(name, value)| {
        let name: String = name.chars().filter(char::is_ascii_alphanumeric).collect();
        !value.is_empty()
            && (SECRET_PARAMS.contains(&name.as_str())
                || SECRET_PARAM_SUFFIXES.iter().any(|s| name.ends_with(s)))
    })
}

/// Giải mã `%XX` một lớp rồi hạ chữ thường ASCII.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let hex = |i: usize| b.get(i).and_then(|c| char::from(*c).to_digit(16));
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match (b[i], hex(i + 1), hex(i + 2)) {
            (b'%', Some(h), Some(l)) => {
                out.push(u8::try_from(h * 16 + l).unwrap_or(b'%'));
                i += 3;
            }
            (c, ..) => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_ascii_lowercase()
}
