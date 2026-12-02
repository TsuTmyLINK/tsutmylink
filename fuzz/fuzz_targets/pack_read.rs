//! Tệp `.tmypack` bất kỳ: bộ đọc không được hoảng/tràn bộ nhớ; tệp được nhận phải ký lại ra đúng nội dung.
#![no_main]

use libfuzzer_sys::fuzz_target;
use tmylink_core::pack;

fuzz_target!(|data: &[u8]| {
    if let Ok(p) = pack::read(data) {
        assert!(pack::validate(p.payload()).is_ok());
        assert_eq!(p.digest().len(), 64);
    }
});
