//! Đồng hồ logic lai (HLC) cho LWW + bia mộ (ADR-0004 mục 4, `LOCAL_SYNC.md` mục 4).
//!
//! Dấu thời gian mã hoá thành chuỗi cố định 36 ký tự `<ms 12 hex>-<đếm 6 hex>-<nút 16 hex>`: so sánh chuỗi
//! (cũng là `ORDER BY` của SQLite) trùng thứ tự `(ms, đếm, nút)`, nên chỉ mục trên cột `hlc` dùng được cho đồng bộ.

use std::fmt;
use std::str::FromStr;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::{Error, Invalid, Result};

/// Độ lệch đồng hồ tối đa chấp nhận từ thiết bị khác (1 giờ). Lớn hơn ⇒ từ chối thay đổi, giao diện nhắc chỉnh giờ.
pub const MAX_DRIFT_MS: u64 = 60 * 60 * 1000;
const MAX_WALL: u64 = (1 << 48) - 1;
const MAX_COUNTER: u32 = (1 << 24) - 1;
/// Độ dài chuỗi HLC.
pub const HLC_LEN: usize = 12 + 1 + 6 + 1 + 16;

/// Mã nút (thiết bị) 64 bit ngẫu nhiên, tạo một lần khi tạo CSDL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct NodeId(pub u64);

impl NodeId {
    /// Mã nút ngẫu nhiên mới.
    pub fn generate() -> Result<Self> {
        let mut b = [0u8; 8];
        getrandom::fill(&mut b).map_err(|_| Error::KeyUnavailable)?;
        Ok(Self(u64::from_be_bytes(b)))
    }
}

impl fmt::Display for NodeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:016x}", self.0)
    }
}

impl FromStr for NodeId {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        if s.len() != 16
            || !s
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Error::invalid("node", Invalid::Format));
        }
        u64::from_str_radix(s, 16)
            .map(Self)
            .map_err(|_| Error::invalid("node", Invalid::Format))
    }
}

/// Một dấu thời gian HLC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Timestamp {
    /// Mili giây Unix (48 bit).
    pub wall_ms: u64,
    /// Bộ đếm logic khi cùng mili giây (24 bit).
    pub counter: u32,
    /// Thiết bị sinh dấu - phá hoà khi trùng `(wall_ms, counter)`.
    pub node: NodeId,
}

impl fmt::Display for Timestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:012x}-{:06x}-{}", self.wall_ms, self.counter, self.node)
    }
}

impl FromStr for Timestamp {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        let bad = || Error::invalid("hlc", Invalid::Format);
        let b = s.as_bytes();
        if b.len() != HLC_LEN || b[12] != b'-' || b[19] != b'-' {
            return Err(bad());
        }
        let hex = |p: &str| {
            p.bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        };
        let (wall, counter, node) = (&s[..12], &s[13..19], &s[20..]);
        if !hex(wall) || !hex(counter) {
            return Err(bad());
        }
        Ok(Self {
            wall_ms: u64::from_str_radix(wall, 16).map_err(|_| bad())?,
            counter: u32::from_str_radix(counter, 16).map_err(|_| bad())?,
            node: node.parse()?,
        })
    }
}

/// Nguồn giờ thực (thay được trong kiểm thử).
pub trait WallClock: Send {
    /// Mili giây Unix hiện tại.
    fn now_ms(&self) -> u64;
}

/// Giờ hệ thống.
#[derive(Debug, Clone, Copy, Default)]
pub struct SystemClock;

impl WallClock for SystemClock {
    fn now_ms(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(MAX_WALL))
    }
}

/// Trạng thái HLC của một thiết bị.
pub struct Hlc {
    clock: Box<dyn WallClock>,
    last: Timestamp,
}

impl fmt::Debug for Hlc {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Hlc")
            .field("last", &self.last)
            .finish_non_exhaustive()
    }
}

impl Hlc {
    /// Khởi tạo; `last` là dấu cao nhất đã cấp/đã thấy (đọc lại từ CSDL) để không lùi khi giờ máy bị chỉnh lùi.
    #[must_use]
    pub fn new(clock: Box<dyn WallClock>, node: NodeId, last: Option<Timestamp>) -> Self {
        let last = last.map_or(
            Timestamp {
                wall_ms: 0,
                counter: 0,
                node,
            },
            |t| Timestamp { node, ..t },
        );
        Self { clock, last }
    }

    /// Mã nút của thiết bị này.
    #[must_use]
    pub fn node(&self) -> NodeId {
        self.last.node
    }

    /// Dấu cao nhất đã cấp hoặc đã thấy.
    #[must_use]
    pub fn last(&self) -> Timestamp {
        self.last
    }

    /// Giờ thực hiện tại (mili giây).
    #[must_use]
    pub fn wall_ms(&self) -> u64 {
        self.clock.now_ms().min(MAX_WALL)
    }

    /// Cấp dấu mới cho một thay đổi cục bộ - luôn lớn hơn mọi dấu trước đó.
    pub fn tick(&mut self) -> Timestamp {
        let pt = self.wall_ms();
        self.last = if pt > self.last.wall_ms {
            Timestamp {
                wall_ms: pt,
                counter: 0,
                node: self.last.node,
            }
        } else {
            self.bump(self.last.wall_ms, self.last.counter)
        };
        self.last
    }

    /// Ghi nhận dấu của thiết bị khác (khi nhận thay đổi). Từ chối nếu lệch quá [`MAX_DRIFT_MS`] về tương lai.
    pub fn observe(&mut self, remote: Timestamp) -> Result<()> {
        let pt = self.wall_ms();
        if remote.wall_ms > pt.saturating_add(MAX_DRIFT_MS) {
            return Err(Error::ClockDrift {
                drift_ms: remote.wall_ms - pt,
            });
        }
        let node = self.last.node;
        let wall = pt.max(self.last.wall_ms).max(remote.wall_ms);
        self.last = if wall == self.last.wall_ms && wall == remote.wall_ms {
            self.bump(wall, self.last.counter.max(remote.counter))
        } else if wall == self.last.wall_ms {
            self.bump(wall, self.last.counter)
        } else if wall == remote.wall_ms {
            self.bump(wall, remote.counter)
        } else {
            Timestamp {
                wall_ms: wall,
                counter: 0,
                node,
            }
        };
        Ok(())
    }

    fn bump(&self, wall: u64, counter: u32) -> Timestamp {
        let node = self.last.node;
        if counter >= MAX_COUNTER {
            // Hết bộ đếm trong cùng mili giây: mượn mili giây kế tiếp (vẫn đơn điệu).
            Timestamp {
                wall_ms: wall + 1,
                counter: 0,
                node,
            }
        } else {
            Timestamp {
                wall_ms: wall,
                counter: counter + 1,
                node,
            }
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU64, Ordering};

    use super::*;

    /// Đồng hồ giả điều khiển được.
    #[derive(Clone, Default)]
    pub struct FakeClock(pub Arc<AtomicU64>);

    impl FakeClock {
        pub fn at(ms: u64) -> Self {
            Self(Arc::new(AtomicU64::new(ms)))
        }
        pub fn set(&self, ms: u64) {
            self.0.store(ms, Ordering::SeqCst);
        }
    }

    impl WallClock for FakeClock {
        fn now_ms(&self) -> u64 {
            self.0.load(Ordering::SeqCst)
        }
    }

    fn hlc(ms: u64, node: u64) -> (Hlc, FakeClock) {
        let c = FakeClock::at(ms);
        (Hlc::new(Box::new(c.clone()), NodeId(node), None), c)
    }

    #[test]
    fn roundtrip_and_order() {
        let a = Timestamp {
            wall_ms: 1_764_633_600_000,
            counter: 5,
            node: NodeId(0xdead_beef),
        };
        let s = a.to_string();
        assert_eq!(s.len(), HLC_LEN);
        assert_eq!(s.parse::<Timestamp>().unwrap(), a);
        let b = Timestamp { counter: 6, ..a };
        let c = Timestamp {
            wall_ms: a.wall_ms + 1,
            counter: 0,
            node: NodeId(0),
        };
        assert!(a.to_string() < b.to_string() && b.to_string() < c.to_string());
        assert!(a < b && b < c);
    }

    #[test]
    fn rejects_bad_strings() {
        for s in [
            "",
            "x",
            "00000000000g-000000-0000000000000000",
            "000000000000_000000-0000000000000000",
            "000000000000-000000-000000000000000G",
            "000000000000-000000-00000000000000000",
        ] {
            assert!(s.parse::<Timestamp>().is_err(), "{s}");
        }
        assert!("ABCDEF0000000000".parse::<NodeId>().is_err());
    }

    #[test]
    fn tick_is_monotonic_even_if_clock_goes_back() {
        let (mut h, c) = hlc(1000, 1);
        let t1 = h.tick();
        let t2 = h.tick();
        assert!(t2 > t1 && t2.wall_ms == 1000 && t2.counter == 1);
        c.set(500);
        let t3 = h.tick();
        assert!(t3 > t2);
        c.set(2000);
        assert_eq!(
            h.tick(),
            Timestamp {
                wall_ms: 2000,
                counter: 0,
                node: NodeId(1)
            }
        );
    }

    #[test]
    fn counter_overflow_borrows_next_ms() {
        let c = FakeClock::at(10);
        let last = Timestamp {
            wall_ms: 10,
            counter: MAX_COUNTER,
            node: NodeId(3),
        };
        let mut h = Hlc::new(Box::new(c), NodeId(3), Some(last));
        assert_eq!(
            h.tick(),
            Timestamp {
                wall_ms: 11,
                counter: 0,
                node: NodeId(3)
            }
        );
    }

    #[test]
    fn observe_merges_and_rejects_drift() {
        let (mut h, c) = hlc(1000, 1);
        h.observe(Timestamp {
            wall_ms: 1500,
            counter: 7,
            node: NodeId(2),
        })
        .unwrap();
        assert!(
            h.tick()
                > Timestamp {
                    wall_ms: 1500,
                    counter: 7,
                    node: NodeId(2)
                }
        );
        // cùng ms ở cả hai phía
        let last = h.last();
        h.observe(Timestamp {
            wall_ms: last.wall_ms,
            counter: last.counter + 3,
            node: NodeId(2),
        })
        .unwrap();
        assert_eq!(h.last().counter, last.counter + 4);
        // đồng hồ máy đã vượt lên
        c.set(9000);
        h.observe(Timestamp {
            wall_ms: 100,
            counter: 0,
            node: NodeId(2),
        })
        .unwrap();
        assert_eq!(
            h.last(),
            Timestamp {
                wall_ms: 9000,
                counter: 0,
                node: NodeId(1)
            }
        );
        // máy này giữ ms cao nhất, remote cũ hơn
        c.set(10);
        h.observe(Timestamp {
            wall_ms: 5,
            counter: 0,
            node: NodeId(2),
        })
        .unwrap();
        assert_eq!(h.last().wall_ms, 9000);
        let err = h.observe(Timestamp {
            wall_ms: 10 + MAX_DRIFT_MS + 1,
            counter: 0,
            node: NodeId(2),
        });
        assert!(matches!(err, Err(Error::ClockDrift { .. })));
        assert_eq!(h.node(), NodeId(1));
        assert!(format!("{h:?}").contains("last"));
    }

    #[test]
    fn system_clock_is_sane() {
        assert!(SystemClock.now_ms() > 1_700_000_000_000);
    }
}
