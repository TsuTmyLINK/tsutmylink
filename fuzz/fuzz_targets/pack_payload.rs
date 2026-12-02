//! Payload bất kỳ được ký bằng khoá cố định: vượt qua chữ ký để thử bộ đọc NỘI DUNG (JSON chuẩn hoá + ràng buộc).
//! Bất biến: payload được nhận thì ký lại bằng `pack::sign` cho đúng payload đó (dạng chuẩn hoá là duy nhất).
#![no_main]

use std::sync::LazyLock;

use libfuzzer_sys::fuzz_target;
use tmylink_core::pack::{self, SigningKey};

static KEY: LazyLock<SigningKey> = LazyLock::new(|| SigningKey::from_bytes(&[42u8; 32]));

fuzz_target!(|data: &[u8]| {
    let file = pack::sign_raw_for_fuzz(data, &KEY);
    if let Ok(p) = pack::read(&file) {
        let again = pack::sign(p.payload(), &KEY).expect("payload đã nhận phải ký lại được");
        assert_eq!(pack::read(&again).expect("đọc lại").payload(), p.payload());
        assert_eq!(again, file, "dạng chuẩn hoá duy nhất");
    }
});
