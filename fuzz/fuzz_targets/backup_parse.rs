//! Tệp `.tsubak` bất kỳ (không mã hoá - nhánh có mã hoá cần Argon2id, đã fuzz ở tsulink): bộ đọc + kiểm khuôn của app
//! không được hoảng/tràn bộ nhớ (THREAT_MODEL T5, ADR-0010).
#![no_main]

use libfuzzer_sys::fuzz_target;
use tmylink_link::backup;

fuzz_target!(|data: &[u8]| {
    let _ = backup::inspect_backup(data);
    let _ = backup::parse_backup(data, None);
});
