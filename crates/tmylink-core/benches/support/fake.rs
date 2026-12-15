//! Sinh sổ văn bản GIẢ tất định cho bench và test ngân sách (PLAN mục 8: chỉ dữ liệu giả).
#![allow(
    dead_code,
    clippy::cast_possible_truncation,
    clippy::expect_used,
    clippy::missing_panics_doc,
    clippy::must_use_candidate
)]

use tmylink_core::{CivilDate, Direction, Document, Status, Store};

const ISSUERS: [&str; 6] = [
    "Sở Y tế (giả)",
    "Sở Tư pháp (giả)",
    "UBND tỉnh (giả)",
    "Bộ Xây dựng (giả)",
    "Phòng Văn hoá (giả)",
    "Công an xã (giả)",
];
const TOPICS: [&str; 12] = [
    "triển khai kế hoạch tiêm chủng",
    "báo cáo tình hình đất đai",
    "hướng dẫn chuyển đổi số",
    "tổng kết công tác tư pháp",
    "kiểm tra an toàn thực phẩm",
    "phòng chống thiên tai",
    "cải cách hành chính",
    "cấp giấy phép xây dựng",
    "quản lý hộ tịch",
    "đề nghị hỗ trợ kinh phí",
    "tuyên truyền pháp luật",
    "giải quyết đơn thư",
];
const PEOPLE: [&str; 5] = ["Nguyễn Văn A", "Trần Thị B", "Lê Văn C", "Phạm Thị D", "Võ Văn E"];

/// Văn bản giả thứ `i`.
pub fn document(i: u32) -> Document {
    // Ngày tăng dần theo `n` (tháng 28 ngày cho gọn) ⇒ ngày nhận/hạn luôn sau ngày ban hành như lõi đòi.
    let d = |n: u32| CivilDate::new(2026, (n / 28 + 1) as u8, (n % 28 + 1) as u8).ok();
    let base = i % 300;
    Document {
        direction: if i.is_multiple_of(3) {
            Direction::Outgoing
        } else {
            Direction::Incoming
        },
        number: format!("{}/GIA-{}", i + 1, ["UBND", "VP", "TP"][(i % 3) as usize]),
        issued_on: d(base),
        received_on: d(base + 1),
        issuer: ISSUERS[(i % 6) as usize].to_owned(),
        summary: format!(
            "V/v {} đợt {} (dữ liệu giả)",
            TOPICS[(i % 12) as usize],
            i % 7 + 1
        ),
        assignee: PEOPLE[(i % 5) as usize].to_owned(),
        department: "Văn phòng (giả)".to_owned(),
        due_on: if i.is_multiple_of(10) { None } else { d(base + 7) },
        status: [Status::New, Status::InProgress, Status::Done, Status::Cancelled][(i % 4) as usize],
        priority: i64::from(i % 3),
        done_on: None,
        ..Document::default()
    }
}

/// Nạp `n` văn bản giả.
pub fn fill(store: &mut Store, n: u32) {
    let docs: Vec<Document> = (0..n).map(document).collect();
    store.insert_many(&docs).expect("ghi văn bản giả");
}
