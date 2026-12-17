#![no_main]
use libfuzzer_sys::fuzz_target;

// Bộ kiểm liên kết (THREAT_MODEL T44): không hoảng loạn, mức chặt không bao giờ nhận thứ mức lỏng từ chối.
fuzz_target!(|data: &[u8]| {
    let Ok(url) = std::str::from_utf8(data) else {
        return;
    };
    if tmylink_url::check_publishable(url).is_ok() {
        assert!(tmylink_url::check_openable(url).is_ok());
    }
    if tmylink_url::check_openable(url).is_ok() {
        assert!(tmylink_url::check_https(url).is_ok());
    }
});
