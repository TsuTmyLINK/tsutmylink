//! Kiểm thử cầu giám sát. KHÔNG gửi yêu cầu ra mạng thật: đích là loopback (luôn bị chặn sau phân giải - ADR-0007
//! mục 2 điều 4) nên lượt kiểm kết thúc tại bộ phân giải có bảo vệ.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use super::*;
use crate::api::directory::generate_db_key;
use tmylink_core::System;

const DAY: i64 = 24 * 3600 * 1000;

fn probe(state: ProbeState, cert_days: Option<i64>) -> Probe {
    let checked_ms = 1_800_000_000_000;
    Probe {
        system_id: "s".into(),
        checked_ms,
        state,
        http_status: None,
        latency_ms: 10,
        cert_expires_ms: cert_days.map(|d| checked_ms + d * DAY),
        error: None,
    }
}

#[test]
fn events_follow_state_transitions_only() {
    use MonitorEventKind::{CertExpiring, Down, Recovered, Slow};
    use ProbeState as S;
    let p = |s| probe(s, None);
    assert_eq!(events_for(None, &p(S::Up)), []);
    assert_eq!(events_for(None, &p(S::Down)), [Down]);
    assert_eq!(events_for(None, &p(S::Slow)), [Slow]);
    assert_eq!(events_for(Some(&p(S::Up)), &p(S::Down)), [Down]);
    assert_eq!(events_for(Some(&p(S::Slow)), &p(S::Down)), [Down]);
    assert_eq!(events_for(Some(&p(S::Down)), &p(S::Down)), []);
    assert_eq!(events_for(Some(&p(S::Down)), &p(S::Up)), [Recovered]);
    assert_eq!(events_for(Some(&p(S::Down)), &p(S::Slow)), [Recovered]);
    assert_eq!(events_for(Some(&p(S::Up)), &p(S::Slow)), [Slow]);
    assert_eq!(events_for(Some(&p(S::Slow)), &p(S::Slow)), []);
    assert_eq!(events_for(Some(&p(S::Slow)), &p(S::Up)), []);
    // Chứng thư: báo khi bước qua ngưỡng 14 ngày, không báo lại mỗi lượt; chứng thư mới (vẫn gần hạn) báo lại.
    let near = probe(S::Up, Some(10));
    assert_eq!(events_for(None, &near), [CertExpiring]);
    assert_eq!(events_for(Some(&probe(S::Up, Some(30))), &near), [CertExpiring]);
    assert_eq!(events_for(Some(&near), &near), []);
    assert_eq!(events_for(Some(&near), &probe(S::Up, Some(9))), [CertExpiring]);
    assert_eq!(events_for(Some(&near), &probe(S::Up, Some(90))), []);
    // Đã hết hạn cũng là "dưới 14 ngày".
    assert_eq!(events_for(None, &probe(S::Up, Some(-1))), [CertExpiring]);
}

fn open() -> (tempfile::TempDir, DirectoryHandle) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tmylink.db").to_string_lossy().into_owned();
    let h = DirectoryHandle::open(path, generate_db_key().unwrap(), true).unwrap();
    (dir, h)
}

fn add_system(h: &DirectoryHandle, url: &str, monitor: bool) -> String {
    let s = System {
        name: "Hệ thống thử".into(),
        url: url.into(),
        monitor,
        ..System::default()
    };
    h.lock().unwrap().insert(&s).unwrap().id
}

#[test]
fn master_switch_off_sends_nothing() {
    let (_d, h) = open();
    assert!(!h.monitor_enabled().unwrap(), "mặc định TẮT");
    add_system(&h, "https://127.0.0.1/", true);
    let r = h.run_due_checks(15, 3000).unwrap();
    assert_eq!(r.checked, 0);
    assert_eq!(r.events, []);
    assert!(h.lock().unwrap().monitor_latest().unwrap().is_empty());
}

#[test]
fn due_checks_record_blocked_loopback_and_report_once() {
    let (_d, h) = open();
    let id = add_system(&h, "https://127.0.0.1/", false);
    h.set_monitor_enabled(true).unwrap();
    // Cờ hệ thống tắt ⇒ không tới lượt.
    assert_eq!(h.run_due_checks(15, 3000).unwrap().checked, 0);
    assert!(h.set_system_monitor(id.clone(), true).unwrap().monitor);
    let r = h.run_due_checks(15, 3000).unwrap();
    assert_eq!(r.checked, 1);
    assert_eq!(r.events.len(), 1);
    let e = &r.events[0];
    assert_eq!(
        (e.system_id.as_str(), e.name.as_str()),
        (id.as_str(), "Hệ thống thử")
    );
    assert_eq!(e.kind, MonitorEventKind::Down);
    assert_eq!(e.probe.error.as_deref(), Some("monitor.blocked_address"));
    // Vừa kiểm ⇒ chưa tới lượt; "Kiểm ngay" bị giới hạn 5 phút.
    assert_eq!(h.run_due_checks(15, 3000).unwrap().checked, 0);
    let err = h.check_now(id.clone(), 3000).unwrap_err();
    assert_eq!(err.code, "monitor.rate_limited");
    assert!(!h.set_system_monitor(id, false).unwrap().monitor);
}

#[test]
fn check_now_needs_no_master_switch_but_unknown_system_fails() {
    let (_d, h) = open();
    let id = add_system(&h, "https://127.0.0.2/", false);
    let r = h.check_now(id, 3000).unwrap();
    assert_eq!(r.checked, 1);
    assert_eq!(r.events[0].kind, MonitorEventKind::Down);
    assert_eq!(
        h.check_now("khong-co".into(), 3000).unwrap_err().code,
        "record.not_found"
    );
    assert_eq!(
        h.set_system_monitor("khong-co".into(), true).unwrap_err().code,
        "record.not_found"
    );
}
