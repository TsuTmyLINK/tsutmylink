//! Số liệu trang Tổng quan (P6): đếm văn bản + tình trạng giám sát gộp theo khoảng (chỉ đọc kho cục bộ).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use common::{T0, open};
use tmylink_core::Direction::{Incoming as In, Outgoing as Out};
use tmylink_core::monitor::{HealthBucket, Probe, ProbeState};
use tmylink_core::{CivilDate, Direction, Document, Status, System};

const H: i64 = 3600 * 1000;

fn doc(direction: Direction, status: Status, due: Option<&str>) -> Document {
    Document {
        direction,
        status,
        summary: "Văn bản giả".into(),
        due_on: due.map(|d| d.parse().unwrap()),
        ..Document::default()
    }
}

#[test]
fn document_stats_counts_status_overdue_and_due_days() {
    let mut f = open();
    let today: CivilDate = "2026-12-30".parse().unwrap();
    let s = &mut f.store;
    s.insert(&doc(In, Status::New, Some("2026-12-29"))).unwrap(); // quá hạn
    s.insert(&doc(In, Status::InProgress, Some("2026-12-01")))
        .unwrap(); // quá hạn
    s.insert(&doc(In, Status::Done, Some("2026-12-01"))).unwrap(); // xong ⇒ không quá hạn
    s.insert(&doc(In, Status::New, Some("2026-12-30"))).unwrap(); // hôm nay
    s.insert(&doc(Out, Status::InProgress, Some("2027-01-01")))
        .unwrap(); // +2, qua năm
    s.insert(&doc(Out, Status::Cancelled, Some("2027-01-01")))
        .unwrap(); // huỷ ⇒ không đếm hạn
    s.insert(&doc(Out, Status::New, Some("2027-01-06"))).unwrap(); // +7 ⇒ ngoài 7 ngày
    s.insert(&doc(Out, Status::New, None)).unwrap();
    let gone = s.insert(&doc(In, Status::New, Some("2026-12-30"))).unwrap().id;
    s.delete::<Document>(&gone).unwrap();

    let st = s.document_stats(today, 7).unwrap();
    assert_eq!(
        (
            st.incoming.new,
            st.incoming.in_progress,
            st.incoming.done,
            st.incoming.cancelled
        ),
        (2, 1, 1, 0)
    );
    assert_eq!(
        (
            st.outgoing.new,
            st.outgoing.in_progress,
            st.outgoing.done,
            st.outgoing.cancelled
        ),
        (2, 1, 0, 1)
    );
    assert_eq!(st.incoming.total() + st.outgoing.total(), 8, "bỏ bản ghi đã xoá");
    assert_eq!(st.overdue, 2);
    assert_eq!(st.due_by_day, [1, 0, 1, 0, 0, 0, 0]);

    // Số ngày kẹp 1..=31.
    assert_eq!(s.document_stats(today, 0).unwrap().due_by_day.len(), 1);
    assert_eq!(s.document_stats(today, 400).unwrap().due_by_day.len(), 31);
    assert_eq!(s.document_stats(today, 8).unwrap().due_by_day[7], 1);
}

fn probe(id: &str, at: i64, state: ProbeState, latency_ms: u64) -> Probe {
    Probe {
        system_id: id.to_owned(),
        checked_ms: at,
        state,
        http_status: (state != ProbeState::Down).then_some(200),
        latency_ms,
        cert_expires_ms: None,
        error: (state == ProbeState::Down).then(|| "monitor.connect".to_owned()),
    }
}

fn sys(name: &str, monitor: bool, sort_order: i64) -> System {
    System {
        name: name.into(),
        url: format!("https://{name}.example.vn/"),
        monitor,
        sort_order,
        ..System::default()
    }
}

#[test]
fn monitor_overview_buckets_and_selection() {
    let mut f = open();
    let t0 = i64::try_from(T0).unwrap();
    let s = &mut f.store;
    let b = s.insert(&sys("b", true, 2)).unwrap().id;
    let a = s.insert(&sys("a", true, 1)).unwrap().id;
    let _quiet = s.insert(&sys("c", false, 0)).unwrap().id; // tắt + chưa có lịch sử ⇒ không hiện
    let was = s.insert(&sys("d", false, 3)).unwrap().id; // tắt nhưng còn lịch sử ⇒ hiện
    s.record_check(&probe(&a, t0 + H, ProbeState::Up, 100)).unwrap();
    s.record_check(&probe(&a, t0 + 2 * H, ProbeState::Slow, 300))
        .unwrap();
    s.record_check(&probe(&a, t0 + 3 * H, ProbeState::Down, 15_000))
        .unwrap();
    s.record_check(&probe(&a, t0 + 25 * H, ProbeState::Up, 50))
        .unwrap();
    s.record_check(&probe(&a, t0 + 49 * H, ProbeState::Up, 70))
        .unwrap(); // sau mốc cuối ⇒ chỉ là `latest`
    s.record_check(&probe(&was, t0 - H, ProbeState::Up, 10)).unwrap(); // trước mốc đầu

    let bounds = [t0, t0 + 24 * H, t0 + 48 * H];
    let o = s.monitor_overview(&bounds).unwrap();
    let ids: Vec<_> = o.iter().map(|h| h.system_id.as_str()).collect();
    assert_eq!(
        ids,
        [a.as_str(), b.as_str(), was.as_str()],
        "theo thứ tự hiển thị"
    );
    assert_eq!(o[0].name, "a");
    assert_eq!(
        o[0].buckets,
        [
            HealthBucket {
                up: 1,
                slow: 1,
                down: 1,
                avg_latency_ms: Some(200)
            },
            HealthBucket {
                up: 1,
                slow: 0,
                down: 0,
                avg_latency_ms: Some(50)
            },
        ],
        "lượt sập không tính vào thời gian phản hồi"
    );
    assert_eq!(o[0].latest.as_ref().unwrap().checked_ms, t0 + 49 * H);
    assert!(o[1].latest.is_none() && o[1].buckets.iter().all(|x| *x == HealthBucket::default()));
    assert!(!o[2].monitor);
    assert_eq!(o[2].buckets, [HealthBucket::default(); 2]);

    for bad in [&[t0][..], &[t0, t0], &[t0 + 1, t0], &[]] {
        assert_eq!(s.monitor_overview(bad).unwrap_err().code(), "record.invalid");
    }
    let many: Vec<i64> = (0..170).map(|i| t0 + i * H).collect();
    assert!(s.monitor_overview(&many).is_err(), "quá 168 khoảng");
}
