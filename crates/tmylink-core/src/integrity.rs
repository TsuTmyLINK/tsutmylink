//! Cổng phiên bản (`APP_INTEGRITY.md` mục 2): bản kê chung có chữ ký ⇒ có bản mới hơn trên kênh + nền tảng của app thì
//! khoá ngay bằng modal (mục 2.2), kèm huy hiệu chấm than vàng/đỏ theo số bản chậm `k` (mục 2.6).
//!
//! Mô-đun này chỉ có logic thuần (không mạng, không giờ hệ thống): nhận byte bản kê + chữ ký, `now`, phiên bản đang chạy
//! và trả quyết định. Tải bản kê (E1) và đệm nằm ở lớp trên.
//!
//! Nguyên tắc an toàn: mọi thứ không chắc (bản kê hỏng, hết hạn, thiếu mục sản phẩm, chuỗi phiên bản lạ) ⇒ KHÔNG khoá,
//! KHÔNG huy hiệu. Khoá nhầm người dùng khi không có bản để cập nhật là lỗi nặng nhất của chuẩn (mục 2.1).

pub mod cache;
#[cfg(feature = "monitor")]
pub mod fetch;
#[cfg(feature = "monitor")]
pub mod install;
pub mod keys;
pub mod manifest;
#[cfg(feature = "monitor")]
pub mod update;

pub use manifest::{ChannelEntry, Manifest, PlatformEntry, Rejected, verify};

use std::cmp::Ordering;

/// Mã sản phẩm trong bản kê chung (= tên repo, như `tsudisk`).
pub const PRODUCT: &str = "tsutmylink";

/// URL bản kê và chữ ký (E1 - `network-egress.json`). Hằng số: không cấu hình nào đổi được (lối vòng qua cổng).
pub const MANIFEST_URL: &str = "https://tsumind.com/.well-known/tsudev/versions.json"; // TMNC-EXCEPTION: đường bản kê đang phục vụ; /.well-known/tsumind/ còn 404 (PLAN HD-0007)
/// URL chữ ký tách của bản kê.
pub const SIGNATURE_URL: &str = "https://tsumind.com/.well-known/tsudev/versions.json.sig"; // TMNC-EXCEPTION: đường bản kê đang phục vụ; /.well-known/tsumind/ còn 404 (PLAN HD-0007)

/// Trang tải mặc định khi bản kê không có `url` hợp lệ - trang Tải về trên website sản phẩm, KHÔNG phải trang Release
/// GitHub (bộ quy ước `PRODUCT_POLICY.md` mục 3.10 điểm 2, ADR-0036): "Tải thủ công" chỉ mở trang trên miền TsuMIND.
pub const DEFAULT_UPDATE_URL: &str = "https://tmylink.tsumind.com/tai-ve/";

/// Kênh phân phối của bản dựng (biết lúc dựng). Tên trùng khoá `channels` của bản kê.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    /// GitHub Releases (bộ cài/APK tải trực tiếp).
    Github,
    /// winget (`microsoft/winget-pkgs`).
    Winget,
    /// Scoop bucket `tsumind-org/scoop-bucket`.
    Scoop,
    /// Microsoft Store.
    MsStore,
    /// Google Play.
    Play,
}

impl Channel {
    /// Tên kênh trong bản kê.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::Winget => "winget",
            Self::Scoop => "scoop",
            Self::MsStore => "msstore",
            Self::Play => "play",
        }
    }

    /// Kênh từ tên; tên lạ ⇒ `None` (lớp gọi dùng `Github`).
    #[must_use]
    pub fn parse(s: &str) -> Option<Self> {
        [Self::Github, Self::Winget, Self::Scoop, Self::MsStore, Self::Play]
            .into_iter()
            .find(|c| c.as_str() == s)
    }
}

/// Nền tảng (mục 2.1.1) - tên cố định.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    /// Windows.
    Windows,
    /// Android.
    Android,
    /// Linux (DỪNG - ADR-0009).
    Linux,
    /// macOS (DỪNG - ADR-0009).
    Macos,
    /// iOS (DỪNG - ADR-0009).
    Ios,
}

impl Platform {
    /// Tên nền tảng trong bản kê.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Windows => "windows",
            Self::Android => "android",
            Self::Linux => "linux",
            Self::Macos => "macos",
            Self::Ios => "ios",
        }
    }

    /// Nền tảng từ tên; tên lạ ⇒ `None`.
    #[must_use]
    pub fn parse(s: &str) -> Option<Self> {
        [Self::Windows, Self::Android, Self::Linux, Self::Macos, Self::Ios]
            .into_iter()
            .find(|p| p.as_str() == s)
    }
}

/// Phiên bản sản phẩm `YY.M.DDNN` (`VERSIONING.md` mục 2), có thể kèm `-beta.N` / `-rc.N`. So như SemVer: ba số rồi
/// bản thử < bản chính thức, `beta` < `rc`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Version {
    major: u32,
    minor: u32,
    patch: u32,
    /// `None` = bản chính thức; `Some((0|1, n))` = beta/rc số n.
    pre: Option<(u8, u32)>,
}

impl Version {
    /// Đọc chuỗi phiên bản (có/không `v` đầu). Sai khuôn ⇒ `None`.
    #[must_use]
    pub fn parse(s: &str) -> Option<Self> {
        let s = s.strip_prefix('v').unwrap_or(s);
        if s.is_empty() || s.len() > 32 {
            return None;
        }
        let (core, pre) = match s.split_once('-') {
            Some((c, p)) => (c, Some(p)),
            None => (s, None),
        };
        let mut it = core.split('.');
        let (Some(a), Some(b), Some(c), None) = (it.next(), it.next(), it.next(), it.next()) else {
            return None;
        };
        let num = |x: &str| -> Option<u32> {
            if x.is_empty() || x.len() > 9 || !x.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            x.parse().ok()
        };
        let pre = match pre {
            None => None,
            Some(p) => {
                let (kind, n) = p.split_once('.')?;
                let kind = match kind {
                    "beta" => 0,
                    "rc" => 1,
                    _ => return None,
                };
                Some((kind, num(n)?))
            }
        };
        Some(Self {
            major: num(a)?,
            minor: num(b)?,
            patch: num(c)?,
            pre,
        })
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| match (self.pre, other.pre) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => a.cmp(&b),
            })
    }
}

/// Mức huy hiệu "bản cũ" (mục 2.6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Badge {
    /// `k` = 0.
    None,
    /// `k` = 1 - vàng.
    Warning,
    /// `k` ≥ 2 - đỏ.
    Critical,
}

impl Badge {
    /// Mức theo `k`: 0 không, 1 vàng, ≥ 2 đỏ.
    #[must_use]
    pub fn from_behind(k: u32) -> Self {
        match k {
            0 => Self::None,
            1 => Self::Warning,
            _ => Self::Critical,
        }
    }
}

/// Quyết định của cổng cho bản đang chạy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate {
    /// Có bản mới hơn ⇒ modal khoá (mục 2.2).
    pub locked: bool,
    /// Phiên bản mới nhất trên kênh + nền tảng (để hiện trong modal).
    pub latest: Option<String>,
    /// URL cho nút **Cập nhật ngay** (đã lọc qua [`allowed_update_url`]).
    pub update_url: String,
    /// `k` - số bản phát hành mới hơn bản đang chạy.
    pub behind: u32,
    /// Mức huy hiệu theo `behind`.
    pub badge: Badge,
}

impl Gate {
    /// Không biết gì (không bản kê, bản kê hỏng/hết hạn) ⇒ không khoá, không huy hiệu.
    #[must_use]
    pub fn open() -> Self {
        Self {
            locked: false,
            latest: None,
            update_url: DEFAULT_UPDATE_URL.to_owned(),
            behind: 0,
            badge: Badge::None,
        }
    }
}

/// Quyết định từ bản kê ĐÃ KIỂM cho `product` trên `channel` + `platform`, bản đang chạy `current`.
///
/// - Có `platforms.<nền tảng>` ⇒ dùng `latest`/`url`/`recent` cấp nền tảng (thiếu `url`/`recent` ⇒ lấy cấp kênh);
///   không có ⇒ cấp kênh (mục 2.1.1). Nền tảng `paused` không được nâng `latest` nên tự nhiên không khoá.
/// - `k` = số phần tử `recent` (hợp lệ, không trùng) lớn hơn `current`; thiếu `recent` mà `current < latest` ⇒ 1;
///   luôn ≥ 1 khi đã khoá (mục 2.6 - không đoán số bản bằng hiệu số phiên bản).
#[must_use]
pub fn decide(m: &Manifest, product: &str, channel: Channel, platform: Platform, current: &str) -> Gate {
    let Some(current) = Version::parse(current) else {
        return Gate::open();
    };
    let Some(entry) = m.channel(product, channel.as_str()) else {
        return Gate::open();
    };
    let plat = entry.platform(platform.as_str());
    let (latest, url, recent) = match plat {
        Some(p) => (
            p.latest.clone(),
            p.url.clone().or(entry.url.clone()),
            p.recent.clone().or(entry.recent.clone()),
        ),
        None => (entry.latest.clone(), entry.url.clone(), entry.recent.clone()),
    };
    let update_url = url
        .as_deref()
        .and_then(allowed_update_url)
        .unwrap_or_else(|| DEFAULT_UPDATE_URL.to_owned());
    let Some(latest_v) = latest.as_deref().and_then(Version::parse) else {
        return Gate {
            update_url,
            ..Gate::open()
        };
    };
    if current >= latest_v {
        return Gate {
            latest,
            update_url,
            ..Gate::open()
        };
    }
    // `recent` đã cắt ≤ 10 mục lúc đọc nên phép đổi sang u32 không tràn.
    let newer = recent.map_or(0, |r| {
        let mut vs: Vec<Version> = r
            .iter()
            .filter_map(|s| Version::parse(s))
            .filter(|v| *v > current)
            .collect();
        vs.sort();
        vs.dedup();
        u32::try_from(vs.len()).unwrap_or(u32::MAX)
    });
    let behind = newer.max(1);
    Gate {
        locked: true,
        latest,
        update_url,
        behind,
        badge: Badge::from_behind(behind),
    }
}

/// Bản kê (đã đệm) → quyết định; bản kê hỏng/hết hạn ⇒ [`Gate::open`].
#[must_use]
pub fn decide_raw(
    body: &[u8],
    sig: &[u8],
    now: i64,
    keys: &[keys::PinnedKey],
    channel: Channel,
    platform: Platform,
    current: &str,
) -> Gate {
    match verify(body, sig, now, None, keys) {
        Ok(m) => decide(&m, PRODUCT, channel, platform, current),
        Err(_) => Gate::open(),
    }
}

/// Giá trị header `X-Tsu-App` (mục 2.1, I5) - thứ DUY NHẤT gửi kèm lượt GET bản kê.
#[must_use]
pub fn app_header_value(current: &str, channel: Channel, platform: Platform) -> String {
    format!("{PRODUCT}/{current}/{}/{}", channel.as_str(), platform.as_str())
}

/// Mã Microsoft Store của app - CHƯA có; khớp `msStoreProductId` của `link_policy.dart`. Rỗng ⇒ URL Store nào cũng trượt.
const MS_STORE_PRODUCT_ID: &str = "";

/// Chỉ nhận URL cập nhật trỏ tới nơi phát hành chính thức của sản phẩm này - bản kê đã ký, nhưng hạn chế thêm một lớp
/// để một mục sai không đưa người dùng tới trang lạ. Không khớp ⇒ `None` (lớp gọi dùng [`DEFAULT_UPDATE_URL`]).
///
/// URL Release GitHub trong trường `url` của bản kê là lớp máy (HD-0220, ADR-0036 bộ quy ước): app không hiện/mở nó cho
/// người dùng, nên nó cũng trượt ở đây và người dùng được đưa về trang Tải về trên website.
#[must_use]
pub fn allowed_update_url(url: &str) -> Option<String> {
    // Cùng luật với `allowedAppLink` của app: Play đúng MỘT tham số `id`; Microsoft Store ghim mã sản phẩm.
    const PLAY: &str = "https://play.google.com/store/apps/details?id=com.tsumind.tmylink";
    const PREFIXES: &[&str] = &["https://tmylink.tsumind.com/"];
    let lower = url.to_ascii_lowercase();
    let clean = url.len() <= 512
        && url.bytes().all(|b| b.is_ascii_graphic() && b != b'\\')
        && !url.contains("..")
        && !url.contains("/./")
        && !["%2e", "%2f", "%5c"].iter().any(|e| lower.contains(e))
        && !url.contains('@');
    let store = !MS_STORE_PRODUCT_ID.is_empty()
        && url.strip_prefix("ms-windows-store://pdp/?productid=") == Some(MS_STORE_PRODUCT_ID);
    (clean && (url == PLAY || store || PREFIXES.iter().any(|p| url.starts_with(p)))).then(|| url.to_owned())
}
