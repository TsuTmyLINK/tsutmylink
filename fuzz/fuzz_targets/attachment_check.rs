//! Tệp đính kèm bất kỳ (THREAT_MODEL T37, ADR-0017): bộ kiểm loại/cấu trúc (quét tên PDF, mục thư mục OLE, thư mục trung
//! tâm ZIP) không được hoảng/treo; tệp được nhận phải dưới trần của loại, tên đã sạch và làm sạch lần nữa không đổi.
#![no_main]

use libfuzzer_sys::fuzz_target;
use tmylink_core::attachment::{allowed_extensions, sanitize_name, validate};

fuzz_target!(|data: &[u8]| {
    // Byte đầu chọn đuôi để mọi nhánh kiểm nội dung đều được thử.
    let Some((&pick, body)) = data.split_first() else { return };
    let exts = allowed_extensions();
    let ext = exts[usize::from(pick) % exts.len()];
    let Ok((name, kind)) = validate(&format!("tep.{ext}"), body) else { return };
    assert_eq!(kind.ext, ext);
    assert!(!body.is_empty() && body.len() <= kind.max_bytes);
    assert_eq!(sanitize_name(&name).as_deref(), Ok(name.as_str()));
});
