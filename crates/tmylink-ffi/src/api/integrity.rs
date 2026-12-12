//! Cổng phiên bản (P8, `APP_INTEGRITY.md` mục 2): quyết định khoá + huy hiệu "bản cũ" cho giao diện.
//!
//! Giao diện truyền thư mục đệm (thư mục hỗ trợ của app), phiên bản đang chạy, kênh (biết lúc dựng) và nền tảng. Lịch
//! kiểm (mở app, quay lại sau ≥ 30 phút, mỗi 6 giờ) do giao diện quyết; mạng chỉ chạy trong [`update_gate_check`].

use std::time::{SystemTime, UNIX_EPOCH};
use tmylink_core::integrity::cache::Cache;
use tmylink_core::integrity::install::{self, InstallRoute};
use tmylink_core::integrity::{Badge, Channel, Gate, Platform, fetch};

/// Mức huy hiệu "bản cũ" (mục 2.6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateBadge {
    /// Đang ở bản mới nhất (hoặc không biết).
    None,
    /// Chậm 1 bản - chấm than vàng.
    Warning,
    /// Chậm ≥ 2 bản - chấm than đỏ.
    Critical,
}

/// Quyết định của cổng.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateGateDto {
    /// Có bản mới hơn ⇒ hiện modal khoá (chỉ khoá vùng của app, không bỏ qua được).
    pub locked: bool,
    /// Phiên bản mới nhất (hiện trong modal).
    pub latest: Option<String>,
    /// URL cho nút **Cập nhật ngay** (đã lọc về nơi phát hành chính thức).
    pub update_url: String,
    /// Số bản phát hành mới hơn bản đang chạy.
    pub behind: u32,
    /// Mức huy hiệu.
    pub badge: UpdateBadge,
    /// Lượt vừa rồi lấy được bản kê mới (chỉ có nghĩa với [`update_gate_check`]).
    pub fresh: bool,
}

fn dto(g: Gate, fresh: bool) -> UpdateGateDto {
    UpdateGateDto {
        locked: g.locked,
        latest: g.latest,
        update_url: g.update_url,
        behind: g.behind,
        badge: match g.badge {
            Badge::None => UpdateBadge::None,
            Badge::Warning => UpdateBadge::Warning,
            Badge::Critical => UpdateBadge::Critical,
        },
        fresh,
    }
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_secs()).ok())
        .unwrap_or(0)
}

/// Kênh lạ ⇒ `github`; nền tảng lạ ⇒ `None` (không biết thì không khoá). Bản cài Scoop đọc kênh `scoop`.
fn target(channel: &str, platform: &str) -> Option<(Channel, Platform)> {
    target_for(install::current_route(), channel, platform)
}

fn target_for(route: InstallRoute, channel: &str, platform: &str) -> Option<(Channel, Platform)> {
    let built = Channel::parse(channel).unwrap_or(Channel::Github);
    Some((route.manifest_channel(built), Platform::parse(platform)?))
}

/// Quyết định chỉ từ bản đệm - không mạng, dùng ngay khi mở app.
#[flutter_rust_bridge::frb(sync)]
#[must_use]
pub fn update_gate_cached(
    cache_dir: String,
    current: String,
    channel: String,
    platform: String,
) -> UpdateGateDto {
    let Some((c, p)) = target(&channel, &platform) else {
        return dto(Gate::open(), false);
    };
    dto(
        fetch::cached(&Cache::new(cache_dir), now(), &current, c, p),
        false,
    )
}

/// Một lượt kiểm (E1: hai GET tới tsumind.com, thời hạn 5 giây). Lỗi mạng ⇒ quyết định theo bản đệm còn hạn.
#[must_use]
pub fn update_gate_check(
    cache_dir: String,
    current: String,
    channel: String,
    platform: String,
) -> UpdateGateDto {
    let Some((c, p)) = target(&channel, &platform) else {
        return dto(Gate::open(), false);
    };
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else {
        return update_gate_cached(cache_dir, current, channel, platform);
    };
    let cache = Cache::new(cache_dir);
    let r = rt.block_on(fetch::check(&cache, now(), &current, c, p));
    dto(r.gate, r.fresh)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ban_cai_scoop_doc_kenh_scoop() {
        assert_eq!(
            target_for(InstallRoute::Scoop, "github", "windows"),
            Some((Channel::Scoop, Platform::Windows))
        );
        assert_eq!(
            target_for(InstallRoute::Nsis, "github", "windows"),
            Some((Channel::Github, Platform::Windows))
        );
        assert_eq!(target_for(InstallRoute::Scoop, "github", "beos"), None);
    }

    #[test]
    fn khong_dem_hoac_nen_tang_la_thi_mo() {
        let dir = std::env::temp_dir().join("tmylink-khong-co-dem-tests");
        let d = dir.to_string_lossy().into_owned();
        let g = update_gate_cached(d.clone(), "26.12.0201".into(), "github".into(), "windows".into());
        assert!(!g.locked && g.badge == UpdateBadge::None);
        let g = update_gate_check(d, "26.12.0201".into(), "github".into(), "beos".into());
        assert!(!g.locked && !g.fresh, "nền tảng lạ ⇒ không gọi mạng, không khoá");
    }
}
