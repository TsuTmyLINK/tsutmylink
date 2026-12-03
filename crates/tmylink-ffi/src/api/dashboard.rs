//! Trang Tổng quan (P6): đếm văn bản + tình trạng giám sát gộp theo khoảng. Chỉ đọc kho cục bộ, không mạng.
//! "Hôm nay" và các mốc khoảng (0 giờ mỗi ngày theo giờ địa phương) do Dart quyết - lõi không phụ thuộc múi giờ.

use tmylink_core::monitor::{HealthBucket, Probe, ProbeState, SystemHealth};
use tmylink_core::query::StatusCounts;
use tmylink_core::{CivilDate, Invalid};

use super::directory::DirectoryHandle;
use super::error::{ApiError, ApiResult};

/// Đếm theo trạng thái.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StatusCountsDto {
    /// Mới.
    pub new: u32,
    /// Đang xử lý.
    pub in_progress: u32,
    /// Đã xong.
    pub done: u32,
    /// Huỷ.
    pub cancelled: u32,
}

/// Số liệu sổ văn bản cho trang Tổng quan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentStatsDto {
    /// Văn bản đến theo trạng thái.
    pub incoming: StatusCountsDto,
    /// Văn bản đi theo trạng thái.
    pub outgoing: StatusCountsDto,
    /// Chưa xong/huỷ, hạn trước hôm nay.
    pub overdue: u32,
    /// Chưa xong/huỷ, hạn đúng ngày hôm nay + i.
    pub due_by_day: Vec<u32>,
}

/// Tình trạng một lượt kiểm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HealthState {
    /// Mở được, nhanh.
    Up,
    /// Mở được nhưng chậm.
    Slow,
    /// Không mở được.
    Down,
}

/// Lượt kiểm (DTO).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProbeDto {
    /// Lúc kiểm (ms Unix).
    pub checked_ms: i64,
    /// Tình trạng.
    pub state: HealthState,
    /// Mã HTTP cuối.
    pub http_status: Option<u16>,
    /// Thời gian phản hồi (ms).
    pub latency_ms: u32,
    /// Chứng thư TLS hết hạn lúc (ms Unix).
    pub cert_expires_ms: Option<i64>,
    /// Mã lỗi `monitor.*` khi sập.
    pub error: Option<String>,
}

/// Gộp lượt kiểm trong một khoảng.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HealthBucketDto {
    /// Số lượt mở được, nhanh.
    pub up: u32,
    /// Số lượt chậm.
    pub slow: u32,
    /// Số lượt sập.
    pub down: u32,
    /// Thời gian phản hồi trung bình của lượt mở được.
    pub avg_latency_ms: Option<u32>,
}

/// Tình trạng một hệ thống.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemHealthDto {
    /// Mã hệ thống.
    pub system_id: String,
    /// Tên.
    pub name: String,
    /// Đang bật giám sát.
    pub monitor: bool,
    /// Lượt kiểm mới nhất.
    pub latest: Option<ProbeDto>,
    /// Gộp theo khoảng `[bounds[i], bounds[i + 1])`.
    pub buckets: Vec<HealthBucketDto>,
}

fn n32(n: u64) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn counts(c: StatusCounts) -> StatusCountsDto {
    StatusCountsDto {
        new: n32(c.new),
        in_progress: n32(c.in_progress),
        done: n32(c.done),
        cancelled: n32(c.cancelled),
    }
}

pub(crate) fn probe_dto(p: Probe) -> ProbeDto {
    ProbeDto {
        checked_ms: p.checked_ms,
        state: match p.state {
            ProbeState::Up => HealthState::Up,
            ProbeState::Slow => HealthState::Slow,
            ProbeState::Down => HealthState::Down,
        },
        http_status: p.http_status,
        latency_ms: n32(p.latency_ms),
        cert_expires_ms: p.cert_expires_ms,
        error: p.error,
    }
}

fn bucket(b: HealthBucket) -> HealthBucketDto {
    HealthBucketDto {
        up: b.up,
        slow: b.slow,
        down: b.down,
        avg_latency_ms: b.avg_latency_ms.map(n32),
    }
}

fn health(h: SystemHealth) -> SystemHealthDto {
    SystemHealthDto {
        system_id: h.system_id,
        name: h.name,
        monitor: h.monitor,
        latest: h.latest.map(probe_dto),
        buckets: h.buckets.into_iter().map(bucket).collect(),
    }
}

impl DirectoryHandle {
    /// Đếm văn bản: `today` dạng `YYYY-MM-DD` (giờ địa phương), `days` số ngày tới (kẹp 1..=31).
    pub fn document_stats(&self, today: String, days: u32) -> ApiResult<DocumentStatsDto> {
        let today = today.trim().parse::<CivilDate>().map_err(|_| {
            ApiError::from(tmylink_core::Error::Invalid {
                field: "today",
                reason: Invalid::Format,
            })
        })?;
        let s = self.lock()?.document_stats(today, days)?;
        Ok(DocumentStatsDto {
            incoming: counts(s.incoming),
            outgoing: counts(s.outgoing),
            overdue: n32(s.overdue),
            due_by_day: s.due_by_day.into_iter().map(n32).collect(),
        })
    }

    /// Tình trạng giám sát gộp theo các mốc tăng dần (2..=169 mốc); mốc lỗi ⇒ `record.invalid`.
    pub fn monitor_overview(&self, bounds: Vec<i64>) -> ApiResult<Vec<SystemHealthDto>> {
        Ok(self
            .lock()?
            .monitor_overview(&bounds)?
            .into_iter()
            .map(health)
            .collect())
    }
}
