//! Giám sát truy cập (P6, ADR-0007): công tắc tổng, cờ từng hệ thống, chạy các lượt đã tới hạn, "Kiểm ngay", và sự kiện
//! để giao diện báo bằng thông báo cục bộ của hệ điều hành.
//!
//! Lịch chạy do giao diện quyết (Windows: hẹn giờ khi app mở; Android: WorkManager của hệ điều hành). Mạng chỉ chạy
//! TRONG hàm này, không giữ khoá kho khi chờ mạng: đọc đích (khoá ngắn) → kiểm (không khoá) → ghi kết quả (khoá ngắn).
//! Sự kiện tính theo CHUYỂN trạng thái so với lượt trước đã lưu (kể cả qua khởi động lại) ⇒ không báo lặp mỗi lượt.

use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use tmylink_core::Store;
use tmylink_core::monitor::{self, Monitor, MonitorConfig, Probe, ProbeState, Target};

use super::dashboard::{ProbeDto, probe_dto};
use super::directory::{DirectoryHandle, SystemDto, found};
use super::error::{ApiError, ApiResult};

/// Chứng thư còn ít hơn chừng này thì cảnh báo (ADR-0005, khớp trang Tổng quan).
pub const CERT_WARN_MS: i64 = 14 * 24 * 3600 * 1000;
/// Chu kỳ người dùng chọn được (phút). Dưới 15 phút không có ích trên Android (WorkManager) và tăng tải máy chủ.
pub const INTERVAL_CHOICES_MIN: [u32; 4] = [15, 30, 60, 180];

/// Loại sự kiện cần báo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MonitorEventKind {
    /// Vừa chuyển sang không mở được.
    Down,
    /// Vừa mở được lại sau khi sập.
    Recovered,
    /// Vừa chuyển sang chậm (từ nhanh hoặc lần đầu).
    Slow,
    /// Chứng thư TLS còn dưới 14 ngày (báo một lần khi bước qua ngưỡng hoặc khi chứng thư đổi).
    CertExpiring,
}

/// Một sự kiện của một hệ thống.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonitorEvent {
    /// Mã hệ thống.
    pub system_id: String,
    /// Tên hệ thống (để giao diện soạn thông báo mà không đọc lại kho).
    pub name: String,
    /// Loại.
    pub kind: MonitorEventKind,
    /// Lượt kiểm sinh ra sự kiện.
    pub probe: ProbeDto,
}

/// Kết quả một lần chạy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonitorRunDto {
    /// Số hệ thống đã kiểm.
    pub checked: u32,
    /// Sự kiện cần báo (có thể rỗng).
    pub events: Vec<MonitorEvent>,
    /// Lượt kiểm cuối của lần chạy ("Kiểm ngay": chính lượt của hệ thống được chọn).
    pub last: Option<ProbeDto>,
}

/// Bộ giám sát dùng lại giữa các lượt (giữ client + bộ đếm tần suất) và runtime riêng cho mạng.
#[derive(Default)]
pub(crate) struct MonitorNet {
    runtime: OnceLock<tokio::runtime::Runtime>,
    monitor: Mutex<Option<(MonitorConfig, Monitor)>>,
}

impl MonitorNet {
    fn runtime(&self) -> ApiResult<&tokio::runtime::Runtime> {
        if let Some(rt) = self.runtime.get() {
            return Ok(rt);
        }
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("tmylink-monitor")
            .enable_all()
            .build()
            .map_err(|_| ApiError::new("internal.runtime", "không tạo được runtime giám sát"))?;
        // Hai luồng cùng tạo: bản thua bị huỷ, dùng bản đã đặt.
        let _ = self.runtime.set(rt);
        self.runtime
            .get()
            .ok_or_else(|| ApiError::new("internal.runtime", "không tạo được runtime giám sát"))
    }

    fn monitor(&self, cfg: MonitorConfig) -> ApiResult<Monitor> {
        let mut slot = self
            .monitor
            .lock()
            .map_err(|_| ApiError::new("internal.poisoned", "bộ giám sát bị khoá hỏng"))?;
        if let Some((c, m)) = slot.as_ref()
            && *c == cfg
        {
            return Ok(m.clone());
        }
        let m = Monitor::new(cfg)?;
        *slot = Some((cfg, m.clone()));
        Ok(m)
    }

    fn run(&self, cfg: MonitorConfig, targets: Vec<Target>) -> ApiResult<Vec<Probe>> {
        let m = self.monitor(cfg)?;
        let now = now_ms();
        Ok(self.runtime()?.block_on(monitor::check_all(&m, targets, now)))
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn config(slow_ms: u32) -> MonitorConfig {
    MonitorConfig {
        slow_ms: u64::from(slow_ms.clamp(500, 30_000)),
        ..MonitorConfig::default()
    }
}

/// Sự kiện của lượt `now` so với lượt trước `prev` của cùng hệ thống.
pub(crate) fn events_for(prev: Option<&Probe>, now: &Probe) -> Vec<MonitorEventKind> {
    let mut out = Vec::new();
    let prev_state = prev.map(|p| p.state);
    match (prev_state, now.state) {
        (Some(ProbeState::Down), ProbeState::Down) => {}
        (_, ProbeState::Down) => out.push(MonitorEventKind::Down),
        (Some(ProbeState::Down), ProbeState::Up | ProbeState::Slow) => out.push(MonitorEventKind::Recovered),
        (None | Some(ProbeState::Up), ProbeState::Slow) => out.push(MonitorEventKind::Slow),
        _ => {}
    }
    let near = |p: &Probe| {
        p.cert_expires_ms
            .is_some_and(|c| c.saturating_sub(p.checked_ms) < CERT_WARN_MS)
    };
    if near(now) {
        let already = prev.is_some_and(|p| near(p) && p.cert_expires_ms == now.cert_expires_ms);
        if !already {
            out.push(MonitorEventKind::CertExpiring);
        }
    }
    out
}

/// Mục còn dấu "tên miền mới" chưa được người dùng xác nhận ⇒ không gửi yêu cầu nào tới đó (`directory.moved`), kể cả khi bản phát
/// đổi đúng lúc giữa hộp hỏi và lệnh này.
fn refuse_moved(store: &Store, id: &str) -> ApiResult<()> {
    if store.moved_systems()?.contains_key(id) {
        return Err(ApiError::new("directory.moved", "liên kết vừa đổi tên miền"));
    }
    Ok(())
}

impl DirectoryHandle {
    /// Công tắc tổng "Giám sát truy cập" (cài đặt của thiết bị, mặc định TẮT, không đồng bộ).
    pub fn monitor_enabled(&self) -> ApiResult<bool> {
        Ok(self.lock()?.monitor_enabled()?)
    }

    /// Bật/tắt công tắc tổng. Tắt ⇒ [`Self::run_due_checks`] không gửi yêu cầu nào; giao diện huỷ lịch nền.
    pub fn set_monitor_enabled(&self, enabled: bool) -> ApiResult<()> {
        Ok(self.lock()?.set_monitor_enabled(enabled)?)
    }

    /// Bật/tắt giám sát một hệ thống (người dùng chọn rõ). Trả về bản ghi sau khi sửa.
    pub fn set_system_monitor(&self, id: String, enabled: bool) -> ApiResult<SystemDto> {
        let mut store = self.lock()?;
        if enabled {
            refuse_moved(&store, &id)?;
        }
        let s = store.set_system_monitor(&id, enabled)?;
        found(s, &store)
    }

    /// Kiểm các hệ thống đã tới lượt theo chu kỳ `interval_min` (kẹp về [`INTERVAL_CHOICES_MIN`]), ngưỡng chậm `slow_ms`.
    /// Công tắc tổng tắt ⇒ không gửi gì, trả 0. Chạy đồng bộ trên luồng của cầu (không chặn giao diện).
    pub fn run_due_checks(&self, interval_min: u32, slow_ms: u32) -> ApiResult<MonitorRunDto> {
        let interval = INTERVAL_CHOICES_MIN
            .iter()
            .copied()
            .find(|c| *c >= interval_min)
            .unwrap_or(INTERVAL_CHOICES_MIN[INTERVAL_CHOICES_MIN.len() - 1]);
        let targets = self.lock()?.monitor_due(i64::from(interval) * 60_000)?;
        self.check_and_record(targets, slow_ms)
    }

    /// "Kiểm ngay" một hệ thống: đồng ý rõ cho đúng một lượt, không cần công tắc tổng; vẫn giữ tối thiểu 5 phút
    /// (`monitor.rate_limited`, `retry_ms` trong chi tiết lỗi).
    pub fn check_now(&self, system_id: String, slow_ms: u32) -> ApiResult<MonitorRunDto> {
        let target = {
            let store = self.lock()?;
            refuse_moved(&store, &system_id)?;
            store.monitor_target(&system_id)?
        };
        self.check_and_record(vec![target], slow_ms)
    }

    fn check_and_record(&self, targets: Vec<Target>, slow_ms: u32) -> ApiResult<MonitorRunDto> {
        if targets.is_empty() {
            return Ok(MonitorRunDto {
                checked: 0,
                events: Vec::new(),
                last: None,
            });
        }
        let probes = self.net.run(config(slow_ms), targets)?;
        let mut store = self.lock()?;
        let mut events = Vec::new();
        for p in &probes {
            let prev = store.monitor_last(&p.system_id)?;
            store.record_check(p)?;
            let kinds = events_for(prev.as_ref(), p);
            if kinds.is_empty() {
                continue;
            }
            let name = store
                .directory_system(&p.system_id)?
                .map(|s| s.data.name)
                .unwrap_or_default();
            for kind in kinds {
                events.push(MonitorEvent {
                    system_id: p.system_id.clone(),
                    name: name.clone(),
                    kind,
                    probe: probe_dto(p.clone()),
                });
            }
        }
        Ok(MonitorRunDto {
            checked: u32::try_from(probes.len()).unwrap_or(u32::MAX),
            events,
            last: probes.last().cloned().map(probe_dto),
        })
    }
}

#[cfg(test)]
mod tests;
