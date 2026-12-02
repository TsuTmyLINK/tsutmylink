#![allow(dead_code, clippy::unwrap_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use tmylink_core::hlc::WallClock;
use tmylink_core::{MemoryKeyProvider, Store};

/// Đồng hồ giả dùng chung giữa test và kho.
#[derive(Clone)]
pub struct Clock(pub Arc<AtomicU64>);

impl Clock {
    pub fn at(ms: u64) -> Self {
        Self(Arc::new(AtomicU64::new(ms)))
    }
    pub fn set(&self, ms: u64) {
        self.0.store(ms, Ordering::SeqCst);
    }
}

impl WallClock for Clock {
    fn now_ms(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
}

pub struct Fixture {
    pub store: Store,
    pub clock: Clock,
    _dir: tempfile::TempDir,
}

/// 02/12/2026 00:00 UTC.
pub const T0: u64 = 1_796_169_600_000;

pub fn open() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let clock = Clock::at(T0);
    let keys = MemoryKeyProvider::random().unwrap();
    let store = Store::open_with_clock(
        &dir.path().join("kho.tmydb"),
        &keys,
        true,
        Box::new(clock.clone()),
    )
    .unwrap();
    Fixture {
        store,
        clock,
        _dir: dir,
    }
}
