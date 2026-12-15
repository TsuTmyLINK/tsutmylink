//! Tệp CSV/XLSX bất kỳ (THREAT_MODEL T21): bộ đọc + kiểm không được hoảng/tràn bộ nhớ (bom zip, ô ở toạ độ cực
//! lớn, CSV hỏng); văn bản đã qua kiểm phải ghi được ra CSV/XLSX và đọc lại đúng như cũ (khứ hồi).
#![no_main]

use std::collections::HashSet;

use libfuzzer_sys::fuzz_target;
use tmylink_core::Direction;
use tmylink_core::tabular::{Field, export_csv, export_xlsx, guess_mapping, plan_import, read_table};

fuzz_target!(|data: &[u8]| {
    let Ok(table) = read_table(data) else { return };
    assert!(!table.rows.is_empty());
    assert!(table.rows.iter().all(|r| r.cells.len() == table.headers.len()));
    let guessed = guess_mapping(&table.headers);
    // Thêm ánh xạ theo vị trí (cột i ↔ trường i) để mọi bộ đọc giá trị đều được thử dù tiêu đề lạ.
    let by_position: Vec<Option<Field>> = (0..table.headers.len()).map(|i| Field::ALL.get(i).copied()).collect();
    for mapping in [guessed, by_position] {
        let Ok(plan) = plan_import(&table, &mapping, Direction::Incoming, &HashSet::new()) else { continue };
        assert_eq!(plan.documents.len() + plan.issues.len() + plan.skipped as usize, table.rows.len());
        let docs: Vec<_> = plan.documents.into_iter().map(|(_, d)| d).collect();
        if docs.is_empty() {
            continue;
        }
        for bytes in [export_csv(&docs).unwrap(), export_xlsx(&docs).unwrap()] {
            let back = read_table(&bytes).unwrap();
            let again = plan_import(&back, &guess_mapping(&back.headers), Direction::Incoming, &HashSet::new()).unwrap();
            let round: Vec<_> = again.documents.into_iter().map(|(_, d)| d).collect();
            assert_eq!(round, docs, "khứ hồi xuất → nhập phải giữ nguyên");
        }
    }
});
