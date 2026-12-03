//! Giám sát truy cập (ADR-0005 mục 6, thay một phần bởi ADR-0007 - ngoại lệ E5; THREAT_MODEL T6/T7/T17): kiểm từ chính
//! thiết bị xem hệ thống có mở được không, nhanh hay chậm, chứng thư TLS còn hạn tới khi nào. Lịch sử chỉ lưu cục bộ, có
//! giới hạn, không gửi đi đâu.
//!
//! Ràng buộc an toàn (thi hành ở đây, giao diện không vượt được):
//! - **Chỉ `HEAD`**, không đọc thân; 405/501 (máy chủ không nhận `HEAD`) coi là "mở được". Client riêng: không cookie,
//!   không header xác thực, không `Accept-Language`, không proxy hệ thống; User-Agent chung [`USER_AGENT`] (T7).
//! - Chỉ `https`; chuyển hướng tự theo tối đa [`MAX_REDIRECTS`] lần và CHỈ tới máy chủ của URL hoặc máy chủ khai báo
//!   trong `monitor_hosts`; ngoài ra dừng với `monitor.redirect_blocked` (T6).
//! - Mỗi hệ thống tối đa một lượt mỗi [`MIN_INTERVAL_MS`] (5 phút) - cả khi người dùng bấm "kiểm ngay"; lịch tự động
//!   rải thời điểm theo thiết bị + hệ thống để nhiều máy không dội cùng lúc (T6).
//! - Không bao giờ kết nối loopback/link-local/không xác định/multicast/dành riêng; địa chỉ riêng bị chặn trừ khi gói
//!   đã ký khai `private_targets` và người dùng xác nhận - kiểm sau phân giải DNS và ở từng bước chuyển hướng; đã chạm
//!   địa chỉ công khai thì không đi tiếp vào địa chỉ riêng ([`crate::netrange`], T17).
//! - Công tắc tổng của thiết bị ([`Store::monitor_enabled`]) mặc định TẮT: tắt ⇒ lịch nền không có đích nào.

use std::collections::HashMap;

use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};

use crate::error::Result;
use crate::store::Store;

/// Khoá `meta` của công tắc tổng giám sát (riêng thiết bị).
const MONITOR_SWITCH: &str = "monitor_enabled";
/// Khoảng tối thiểu giữa hai lượt kiểm một hệ thống.
pub const MIN_INTERVAL_MS: i64 = 5 * 60 * 1000;
/// Giữ lịch sử 7 ngày.
pub const HISTORY_MS: i64 = 7 * 24 * 3600 * 1000;
/// Tối đa số lượt lưu cho một hệ thống (7 ngày x 5 phút = 2.016, làm tròn lên).
pub const MAX_HISTORY_PER_SYSTEM: i64 = 2100;
/// Số lần theo chuyển hướng tối đa.
pub const MAX_REDIRECTS: usize = 5;
/// Ngưỡng "chậm" mặc định.
pub const DEFAULT_SLOW_MS: u64 = 3000;
/// Thời gian chờ mặc định của một lượt kiểm (cả chuyển hướng).
pub const DEFAULT_TIMEOUT_MS: u64 = 15_000;

/// Tình trạng một lượt kiểm.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProbeState {
    /// Mở được, phản hồi dưới ngưỡng chậm.
    Up,
    /// Mở được nhưng chậm hơn ngưỡng.
    Slow,
    /// Không mở được (lỗi mạng/TLS, 5xx, chuyển hướng bị chặn).
    Down,
}

impl ProbeState {
    /// Giá trị lưu trong CSDL.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Up => "up",
            Self::Slow => "slow",
            Self::Down => "down",
        }
    }

    fn parse(s: &str) -> Self {
        match s {
            "up" => Self::Up,
            "slow" => Self::Slow,
            _ => Self::Down,
        }
    }
}

/// Kết quả một lượt kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Probe {
    /// Hệ thống.
    pub system_id: String,
    /// Lúc kiểm (mili giây Unix).
    pub checked_ms: i64,
    /// Tình trạng.
    pub state: ProbeState,
    /// Mã HTTP của phản hồi cuối (nếu có).
    pub http_status: Option<u16>,
    /// Thời gian từ lúc gửi tới khi có phản hồi cuối (gồm chuyển hướng).
    pub latency_ms: u64,
    /// Chứng thư TLS của máy chủ cuối hết hạn lúc (mili giây Unix).
    pub cert_expires_ms: Option<i64>,
    /// Mã lỗi ổn định (`monitor.*`) khi `Down`.
    pub error: Option<String>,
}

/// Một hệ thống cần kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    /// Mã hệ thống.
    pub system_id: String,
    /// URL `https://`.
    pub url: String,
    /// Máy chủ phụ được phép theo khi chuyển hướng.
    pub hosts: Vec<String>,
    /// Quyền địa chỉ riêng (mục `private_targets` của gói đã ký mà người dùng đã xác nhận); rỗng = chặn mọi địa chỉ riêng.
    pub private: Vec<String>,
}

/// Mã lỗi giám sát (ổn định, giao diện dịch).
pub mod codes {
    /// URL không hợp lệ hoặc không phải `https`.
    pub const BAD_URL: &str = "monitor.bad_url";
    /// Địa chỉ đích bị cấm (loopback, link-local...).
    pub const BLOCKED_ADDRESS: &str = "monitor.blocked_address";
    /// Hệ thống vừa được kiểm chưa đủ 5 phút.
    pub const RATE_LIMITED: &str = "monitor.rate_limited";
    /// Chuyển hướng ra ngoài miền khai báo hoặc sang `http`.
    pub const REDIRECT_BLOCKED: &str = "monitor.redirect_blocked";
    /// Quá nhiều chuyển hướng.
    pub const TOO_MANY_REDIRECTS: &str = "monitor.too_many_redirects";
    /// Hết thời gian chờ.
    pub const TIMEOUT: &str = "monitor.timeout";
    /// Không kết nối được (DNS, TCP, TLS).
    pub const CONNECT: &str = "monitor.connect";
    /// Lỗi khác khi gửi yêu cầu.
    pub const REQUEST: &str = "monitor.request";
    /// Máy chủ trả 5xx.
    pub const SERVER_ERROR: &str = "monitor.server_error";
}

/// Trần số khoảng của [`Store::monitor_overview`] (7 ngày theo giờ, hay 31 ngày theo ngày).
pub const MAX_BUCKETS: usize = 168;

/// Gộp các lượt kiểm trong một khoảng thời gian.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct HealthBucket {
    /// Số lượt `Up`.
    pub up: u32,
    /// Số lượt `Slow`.
    pub slow: u32,
    /// Số lượt `Down`.
    pub down: u32,
    /// Thời gian phản hồi trung bình của các lượt mở được (`Up` + `Slow`).
    pub avg_latency_ms: Option<u64>,
}

/// Tình trạng một hệ thống cho trang Tổng quan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemHealth {
    /// Mã hệ thống.
    pub system_id: String,
    /// Tên hệ thống.
    pub name: String,
    /// Đang bật giám sát.
    pub monitor: bool,
    /// Lượt kiểm mới nhất (mọi thời điểm).
    pub latest: Option<Probe>,
    /// Gộp theo khoảng `[bounds[i], bounds[i + 1])`.
    pub buckets: Vec<HealthBucket>,
}

/// Độ lệch thời điểm (0..`interval/5`, tối đa 60 giây) của một hệ thống trên một thiết bị trong một chu kỳ: rải các
/// lượt kiểm để nhiều thiết bị cùng đơn vị không gửi cùng lúc. Tất định theo (thiết bị, hệ thống, chu kỳ) để kiểm thử
/// được, nhưng khác nhau giữa các thiết bị vì mã nút ngẫu nhiên.
#[must_use]
pub fn jitter_ms(node: &str, system_id: &str, interval_ms: i64, slot: i64) -> i64 {
    let span = (interval_ms / 5).clamp(1, 60_000);
    let mut h = Sha256::new();
    h.update(node.as_bytes());
    h.update([0]);
    h.update(system_id.as_bytes());
    h.update(slot.to_be_bytes());
    let d = h.finalize();
    let v = u64::from_be_bytes([d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7]]);
    i64::try_from(v % u64::try_from(span).unwrap_or(1)).unwrap_or(0)
}

impl Store {
    /// Công tắc tổng "Giám sát truy cập" của thiết bị này (cài đặt riêng thiết bị, KHÔNG đồng bộ). Mặc định TẮT.
    pub fn monitor_enabled(&self) -> Result<bool> {
        Ok(crate::store::meta_get(&self.conn, MONITOR_SWITCH)?.as_deref() == Some("1"))
    }

    /// Bật/tắt công tắc tổng. Tắt ⇒ [`Store::monitor_due`] không trả đích nào (giao diện huỷ lịch nền ngay).
    pub fn set_monitor_enabled(&mut self, on: bool) -> Result<()> {
        crate::store::meta_set(&self.conn, MONITOR_SWITCH, if on { "1" } else { "0" })
    }

    /// Hệ thống đang bật giám sát và đã tới lượt: lượt cuối cách hơn `interval_ms` (kẹp >= 5 phút) + độ lệch rải.
    /// Công tắc tổng tắt ⇒ rỗng.
    pub fn monitor_due(&self, interval_ms: i64) -> Result<Vec<Target>> {
        if !self.monitor_enabled()? {
            return Ok(Vec::new());
        }
        let interval = interval_ms.max(MIN_INTERVAL_MS);
        let now = self.now_ms();
        let node = self.node().to_string();
        let mut out = Vec::new();
        for (t, last) in self.monitor_rows(None)? {
            let due = last.is_none_or(|l| {
                let slot = l / interval;
                now >= l.saturating_add(interval).saturating_add(jitter_ms(
                    &node,
                    &t.system_id,
                    interval,
                    slot,
                ))
            });
            if due {
                out.push(t);
            }
        }
        Ok(out)
    }

    /// "Kiểm ngay" một hệ thống: đồng ý rõ cho đúng một lượt, đúng một mục - không cần công tắc tổng hay cờ `monitor`, không
    /// đổi cả hai (ADR-0007 mục 8 câu 3). Vẫn giữ tối thiểu 5 phút/hệ thống.
    pub fn monitor_target(&self, system_id: &str) -> Result<Target> {
        let Some((t, last)) = self.monitor_rows(Some(system_id))?.into_iter().next() else {
            return Err(crate::Error::NotFound {
                entity: crate::Entity::System,
                id: system_id.to_owned(),
            });
        };
        if let Some(l) = last {
            let next = l.saturating_add(MIN_INTERVAL_MS);
            let now = self.now_ms();
            if now < next {
                return Err(crate::Error::MonitorRateLimited { retry_ms: next - now });
            }
        }
        Ok(t)
    }

    /// Đích kiểm + lượt cuối. `one = None`: mọi hệ thống bật `monitor`; `Some(id)`: đúng hệ thống đó (bỏ qua cờ).
    /// Quyền địa chỉ riêng chỉ lấy từ gói đã cài mà người dùng đã xác nhận (`private_ok = 1`).
    fn monitor_rows(&self, one: Option<&str>) -> Result<Vec<(Target, Option<i64>)>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT s.id, s.url, s.monitor_hosts,
                    (SELECT max(c.checked_ms) FROM monitor_checks c WHERE c.system_id = s.id),
                    (SELECT p.private_targets FROM packs p WHERE p.pack_id = s.pack_id AND p.private_ok = 1)
             FROM systems s
             WHERE s.deleted = 0 AND ((?1 IS NULL AND s.monitor = 1) OR s.id = ?1)
             ORDER BY s.sort_order, s.seq",
        )?;
        let rows = stmt.query_map([one], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<String>>(4)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (id, url, hosts, last, private) = row?;
            let private: Vec<String> = private
                .map(|p| serde_json::from_str(&p))
                .transpose()?
                .unwrap_or_default();
            out.push((
                Target {
                    system_id: id,
                    url,
                    hosts: hosts
                        .split(' ')
                        .filter(|h| !h.is_empty())
                        .map(str::to_owned)
                        .collect(),
                    private,
                },
                last,
            ));
        }
        Ok(out)
    }

    /// Lưu kết quả lượt kiểm rồi cắt lịch sử của hệ thống đó (7 ngày, tối đa 2.100 lượt).
    pub fn record_check(&mut self, p: &Probe) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO monitor_checks
               (system_id, checked_ms, state, http_status, latency_ms, cert_expires_ms, error)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                p.system_id,
                p.checked_ms,
                p.state.as_str(),
                p.http_status,
                i64::try_from(p.latency_ms).unwrap_or(i64::MAX),
                p.cert_expires_ms,
                p.error
            ],
        )?;
        tx.execute(
            "DELETE FROM monitor_checks WHERE system_id = ?1 AND (checked_ms < ?2 OR checked_ms <= coalesce((
               SELECT checked_ms FROM monitor_checks WHERE system_id = ?1
               ORDER BY checked_ms DESC LIMIT 1 OFFSET ?3), -9223372036854775808))",
            params![p.system_id, p.checked_ms - HISTORY_MS, MAX_HISTORY_PER_SYSTEM],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Lịch sử của một hệ thống từ `since_ms`, cũ trước.
    pub fn monitor_history(&self, system_id: &str, since_ms: i64) -> Result<Vec<Probe>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT system_id, checked_ms, state, http_status, latency_ms, cert_expires_ms, error
             FROM monitor_checks WHERE system_id = ?1 AND checked_ms >= ?2 ORDER BY checked_ms",
        )?;
        stmt.query_map(params![system_id, since_ms], read_probe)?
            .map(|x| x.map_err(Into::into))
            .collect()
    }

    /// Lượt kiểm mới nhất của mỗi hệ thống (theo mã hệ thống).
    pub fn monitor_latest(&self) -> Result<HashMap<String, Probe>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT c.system_id, c.checked_ms, c.state, c.http_status, c.latency_ms, c.cert_expires_ms, c.error
             FROM monitor_checks c
             WHERE c.checked_ms = (SELECT max(checked_ms) FROM monitor_checks WHERE system_id = c.system_id)",
        )?;
        stmt.query_map([], read_probe)?
            .map(|x| x.map(|p| (p.system_id.clone(), p)).map_err(Into::into))
            .collect()
    }

    /// Lượt kiểm cuối của một hệ thống.
    pub fn monitor_last(&self, system_id: &str) -> Result<Option<Probe>> {
        Ok(self
            .conn
            .query_row(
                "SELECT system_id, checked_ms, state, http_status, latency_ms, cert_expires_ms, error
                 FROM monitor_checks WHERE system_id = ?1 ORDER BY checked_ms DESC LIMIT 1",
                [system_id],
                read_probe,
            )
            .optional()?)
    }

    /// Tình trạng cho trang Tổng quan: hệ thống bật giám sát hoặc có lịch sử, theo thứ tự hiển thị. `bounds` là các mốc
    /// tăng dần (giao diện tính theo giờ địa phương, vd. 0 giờ mỗi ngày); mốc lỗi ⇒ `record.invalid` `bounds`.
    pub fn monitor_overview(&self, bounds: &[i64]) -> Result<Vec<SystemHealth>> {
        if bounds.len() < 2 || bounds.len() > MAX_BUCKETS + 1 || bounds.windows(2).any(|w| w[0] >= w[1]) {
            return Err(crate::Error::invalid("bounds", crate::Invalid::Format));
        }
        let (from, to) = (bounds[0], bounds[bounds.len() - 1]);
        let latest = self.monitor_latest()?;
        let mut stmt = self.conn.prepare_cached(
            "SELECT s.id, s.name, s.monitor FROM systems s
             WHERE s.deleted = 0
               AND (s.monitor = 1 OR EXISTS (SELECT 1 FROM monitor_checks c WHERE c.system_id = s.id))
             ORDER BY s.sort_order, s.seq",
        )?;
        let systems = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut checks = self.conn.prepare_cached(
            "SELECT checked_ms, state, latency_ms FROM monitor_checks
             WHERE system_id = ?1 AND checked_ms >= ?2 AND checked_ms < ?3",
        )?;
        let mut out = Vec::with_capacity(systems.len());
        for (id, name, monitor) in systems {
            let mut buckets = vec![HealthBucket::default(); bounds.len() - 1];
            let mut sums = vec![(0u64, 0u64); buckets.len()];
            let rows = checks.query_map(params![id, from, to], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))
            })?;
            for row in rows {
                let (at, state, latency) = row?;
                // Mốc cuối <= `at` (có ít nhất bounds[0] vì `at >= from`).
                let i = bounds.partition_point(|&b| b <= at).saturating_sub(1);
                let (Some(b), Some(sum)) = (buckets.get_mut(i), sums.get_mut(i)) else {
                    continue;
                };
                match ProbeState::parse(&state) {
                    ProbeState::Up => b.up += 1,
                    ProbeState::Slow => b.slow += 1,
                    ProbeState::Down => {
                        b.down += 1;
                        continue;
                    }
                }
                sum.0 += u64::try_from(latency).unwrap_or(0);
                sum.1 += 1;
            }
            for (b, (total, n)) in buckets.iter_mut().zip(sums) {
                b.avg_latency_ms = (n > 0).then(|| total / n);
            }
            out.push(SystemHealth {
                latest: latest.get(&id).cloned(),
                system_id: id,
                name,
                monitor,
                buckets,
            });
        }
        Ok(out)
    }

    /// Xoá toàn bộ lịch sử giám sát (người dùng chọn trong cài đặt).
    pub fn clear_monitor_history(&mut self) -> Result<usize> {
        Ok(self.conn.execute("DELETE FROM monitor_checks", [])?)
    }
}

fn read_probe(r: &rusqlite::Row<'_>) -> rusqlite::Result<Probe> {
    let state: String = r.get(2)?;
    let latency: i64 = r.get(4)?;
    Ok(Probe {
        system_id: r.get(0)?,
        checked_ms: r.get(1)?,
        state: ProbeState::parse(&state),
        http_status: r.get(3)?,
        latency_ms: u64::try_from(latency).unwrap_or(0),
        cert_expires_ms: r.get(5)?,
        error: r.get(6)?,
    })
}

#[cfg(feature = "monitor")]
pub(crate) mod net;
#[cfg(feature = "monitor")]
pub use net::{Monitor, MonitorConfig, USER_AGENT, cert_not_after_ms, check_all, is_blocked_ip};
