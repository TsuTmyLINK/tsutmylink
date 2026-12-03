//! Lịch kiểm + lịch sử giám sát cục bộ (không mạng).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use common::{T0, open};
use tmylink_core::System;
use tmylink_core::monitor::{
    HISTORY_MS, MAX_HISTORY_PER_SYSTEM, MIN_INTERVAL_MS, Probe, ProbeState, jitter_ms,
};

fn t0() -> i64 {
    i64::try_from(T0).unwrap()
}

fn probe(id: &str, at: i64, state: ProbeState) -> Probe {
    Probe {
        system_id: id.to_owned(),
        checked_ms: at,
        state,
        http_status: Some(200),
        latency_ms: 120,
        cert_expires_ms: Some(at + 90 * 24 * 3600 * 1000),
        error: None,
    }
}

fn sys(name: &str, monitor: bool) -> System {
    System {
        name: name.into(),
        url: format!("https://{name}.example.vn/"),
        monitor,
        monitor_hosts: "sso.example.vn".into(),
        ..System::default()
    }
}

#[test]
fn due_respects_flag_interval_and_jitter() {
    let mut f = open();
    let a = f.store.insert(&sys("a", true)).unwrap().id;
    let _off = f.store.insert(&sys("b", false)).unwrap().id;
    let gone = f.store.insert(&sys("c", true)).unwrap().id;
    f.store.delete::<System>(&gone).unwrap();
    // Công tắc tổng mặc định TẮT ⇒ không đích nào (ADR-0007 điều 3).
    assert!(!f.store.monitor_enabled().unwrap());
    assert_eq!(f.store.monitor_due(0).unwrap(), Vec::new());
    f.store.set_monitor_enabled(true).unwrap();
    let due = f.store.monitor_due(0).unwrap();
    assert_eq!(due.len(), 1, "chỉ hệ thống bật giám sát, còn sống");
    assert_eq!(due[0].system_id, a);
    assert_eq!(due[0].url, "https://a.example.vn/");
    assert_eq!(due[0].hosts, ["sso.example.vn"]);

    f.store.record_check(&probe(&a, t0(), ProbeState::Up)).unwrap();
    // Khoảng < 5 phút bị kẹp lên 5 phút.
    f.clock.set(T0 + 60_000);
    assert_eq!(f.store.monitor_due(1000).unwrap().len(), 0);
    f.clock.set(T0 + 299_000);
    assert_eq!(f.store.monitor_due(0).unwrap().len(), 0);
    let node = f.store.node().to_string();
    let j = jitter_ms(&node, &a, MIN_INTERVAL_MS, t0() / MIN_INTERVAL_MS);
    assert!((0..=60_000).contains(&j));
    let at = u64::try_from(t0() + MIN_INTERVAL_MS + j).unwrap();
    if j > 0 {
        f.clock.set(at - 1);
        assert_eq!(f.store.monitor_due(0).unwrap().len(), 0);
    }
    f.clock.set(at);
    assert_eq!(f.store.monitor_due(0).unwrap().len(), 1);
}

#[test]
fn jitter_spreads_and_is_bounded() {
    let mut seen = std::collections::HashSet::new();
    for i in 0..50 {
        let j = jitter_ms("nut-a", &format!("he-thong-{i}"), MIN_INTERVAL_MS, 1);
        assert!((0..60_000).contains(&j));
        seen.insert(j);
    }
    assert!(seen.len() > 40, "rải đều");
    assert_ne!(
        jitter_ms("nut-a", "x", MIN_INTERVAL_MS, 1),
        jitter_ms("nut-b", "x", MIN_INTERVAL_MS, 1)
    );
    assert_eq!(jitter_ms("n", "x", 0, 0), 0);
}

#[test]
fn history_latest_and_clear() {
    let mut f = open();
    f.store
        .record_check(&probe("s1", t0() - 600_000, ProbeState::Up))
        .unwrap();
    let mut down = probe("s1", t0(), ProbeState::Down);
    down.http_status = None;
    down.cert_expires_ms = None;
    down.error = Some("monitor.timeout".into());
    f.store.record_check(&down).unwrap();
    f.store
        .record_check(&probe("s2", t0() - 1, ProbeState::Slow))
        .unwrap();
    let h = f.store.monitor_history("s1", 0).unwrap();
    assert_eq!(h.len(), 2);
    assert_eq!(h[1], down);
    assert_eq!(f.store.monitor_history("s1", t0()).unwrap().len(), 1);
    let latest = f.store.monitor_latest().unwrap();
    assert_eq!(latest.len(), 2);
    assert_eq!(latest["s1"].state, ProbeState::Down);
    assert_eq!(latest["s2"].state, ProbeState::Slow);
    assert_eq!(f.store.monitor_last("s2").unwrap().unwrap().checked_ms, t0() - 1);
    assert!(f.store.monitor_last("khong-co").unwrap().is_none());
    assert_eq!(f.store.clear_monitor_history().unwrap(), 3);
    assert_eq!(f.store.monitor_latest().unwrap().len(), 0);
    assert_eq!(ProbeState::Up.as_str(), "up");
}

#[test]
fn history_is_bounded_by_age_and_count() {
    let mut f = open();
    // Lượt quá 7 ngày bị cắt khi có lượt mới.
    f.store
        .record_check(&probe("s", t0() - HISTORY_MS - 1, ProbeState::Up))
        .unwrap();
    f.store.record_check(&probe("s", t0(), ProbeState::Up)).unwrap();
    assert_eq!(f.store.monitor_history("s", 0).unwrap().len(), 1);
    // Không quá MAX_HISTORY_PER_SYSTEM lượt (kể cả khi ghi dày hơn 5 phút, vd. đồng hồ chỉnh tay).
    for i in 1..=(MAX_HISTORY_PER_SYSTEM + 50) {
        f.store
            .record_check(&probe("s", t0() + i, ProbeState::Up))
            .unwrap();
    }
    let h = f.store.monitor_history("s", 0).unwrap();
    assert_eq!(i64::try_from(h.len()).unwrap(), MAX_HISTORY_PER_SYSTEM);
    assert_eq!(h.last().unwrap().checked_ms, t0() + MAX_HISTORY_PER_SYSTEM + 50);
    // Hệ thống khác không bị cắt theo.
    f.store
        .record_check(&probe("khac", t0() - 1000, ProbeState::Up))
        .unwrap();
    assert_eq!(f.store.monitor_history("khac", 0).unwrap().len(), 1);
}
