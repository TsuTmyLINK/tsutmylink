//! Bản kê phiên bản bất kỳ (APP_INTEGRITY mục 2.1, THREAT_MODEL T25): bộ kiểm chữ ký + đọc lỏng mục sản phẩm + quyết
//! định khoá/huy hiệu không được hoảng hay treo. Ký lại byte đầu vào bằng khoá thử cố định để fuzz đi được qua bước
//! chữ ký tới phần đọc JSON (với khoá production thì mọi đầu vào dừng ở chữ ký).
#![no_main]

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use ed25519_dalek::{Signer, SigningKey};
use libfuzzer_sys::fuzz_target;
use tmylink_core::integrity::{Channel, Platform, decide, decide_raw, verify};

fuzz_target!(|data: &[u8]| {
    let key = SigningKey::from_bytes(&[7u8; 32]);
    let keys = [("fuzz", key.verifying_key().to_bytes())];
    // Nhánh 1: byte thô làm chữ ký (đường production thật).
    let _ = decide_raw(b"{}", data, 0, &keys, Channel::Github, Platform::Windows, "26.12.0201");
    // Nhánh 2: byte thô làm bản kê, chữ ký đúng.
    let h = B64.encode(r#"{"alg":"EdDSA","kid":"fuzz"}"#);
    let sig = key.sign(format!("{h}.{}", B64.encode(data)).as_bytes());
    let sig = format!("{h}..{}", B64.encode(sig.to_bytes()));
    if let Ok(m) = verify(data, sig.as_bytes(), 0, None, &keys) {
        for (c, p) in [(Channel::Github, Platform::Windows), (Channel::Play, Platform::Android)] {
            let _ = decide(&m, "tsutmylink", c, p, "26.12.0201");
        }
    }
});
