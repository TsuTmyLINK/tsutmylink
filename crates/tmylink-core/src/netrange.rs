//! Phân loại địa chỉ đích của giám sát + quyền "địa chỉ trong mạng nội bộ" do gói đã ký khai (ADR-0007 mục 2 điều 4, mục 3).
//!
//! - [`ip_class`]: mọi địa chỉ thuộc đúng một lớp - công khai (được kiểm), riêng (chặn mặc định), cấm (không bao giờ).
//! - [`PrivateTarget`]: một mục `private_targets` của gói: tên máy chủ cụ thể hoặc dải hẹp (IPv4 >= `/24`, IPv6 >= `/64`)
//!   nằm trọn trong không gian địa chỉ riêng. Rộng hơn ⇒ cả gói bị từ chối, không cắt bớt âm thầm.
//! - [`PrivateAllow`]: tập quyền của một hệ thống (đã người dùng xác nhận) - bộ phân giải chỉ cho kết nối tới địa chỉ riêng
//!   khớp tập này.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// Số mục `private_targets` tối đa của một gói.
pub const MAX_PRIVATE_TARGETS: usize = 16;
/// Dải IPv4 rộng nhất gói được khai.
pub const MIN_PREFIX_V4: u8 = 24;
/// Dải IPv6 rộng nhất gói được khai.
pub const MIN_PREFIX_V6: u8 = 64;

/// Lớp của một địa chỉ đích.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IpClass {
    /// Địa chỉ công khai - được kiểm.
    Public,
    /// Địa chỉ riêng (10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7) - chặn trừ khi gói đã ký khai + người dùng xác nhận.
    Private,
    /// Không bao giờ kết nối: loopback, link-local (gồm 169.254.169.254), multicast, không xác định, broadcast, dành riêng,
    /// tài liệu, đo kiểm.
    Forbidden,
}

/// Lớp của `ip`. `allow_loopback` chỉ dùng trong kiểm thử (máy chủ giả trên 127.0.0.1) - loopback khi đó coi là công khai.
#[must_use]
pub fn ip_class(ip: IpAddr, allow_loopback: bool) -> IpClass {
    match ip {
        IpAddr::V4(v4) => v4_class(v4, allow_loopback),
        IpAddr::V6(v6) => {
            if let Some(v4) = embedded_v4(v6) {
                return v4_class(v4, allow_loopback);
            }
            let s = v6.segments();
            if v6.is_loopback() {
                return if allow_loopback {
                    IpClass::Public
                } else {
                    IpClass::Forbidden
                };
            }
            if v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unicast_link_local()
                || (s[0] & 0xffc0) == 0xfec0 // site-local cũ
                || (s[0] == 0x2001 && s[1] == 0x0db8) // tài liệu
                || s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0
            // loại bỏ 100::/64
            {
                return IpClass::Forbidden;
            }
            if (s[0] & 0xfe00) == 0xfc00 {
                return IpClass::Private;
            }
            IpClass::Public
        }
    }
}

fn v4_class(v4: Ipv4Addr, allow_loopback: bool) -> IpClass {
    let o = v4.octets();
    if v4.is_loopback() {
        return if allow_loopback {
            IpClass::Public
        } else {
            IpClass::Forbidden
        };
    }
    if v4.is_unspecified()
        || v4.is_link_local()
        || v4.is_multicast()
        || v4.is_broadcast()
        || o[0] == 0
        || o[0] >= 240 // dành riêng 240/4
        || (o[0] == 192 && o[1] == 0 && (o[2] == 0 || o[2] == 2)) // 192.0.0/24 IETF, 192.0.2/24 tài liệu
        || (o[0] == 198 && (o[1] & 0xfe) == 18) // 198.18/15 đo kiểm
        || (o[0] == 198 && o[1] == 51 && o[2] == 100)
        || (o[0] == 203 && o[1] == 0 && o[2] == 113)
    {
        return IpClass::Forbidden;
    }
    if is_private_v4(v4) {
        return IpClass::Private;
    }
    IpClass::Public
}

fn is_private_v4(v4: Ipv4Addr) -> bool {
    let o = v4.octets();
    o[0] == 10
        || (o[0] == 172 && (o[1] & 0xf0) == 16)
        || (o[0] == 192 && o[1] == 168)
        || (o[0] == 100 && (o[1] & 0xc0) == 64)
}

/// IPv4 nằm trong IPv6: ánh xạ `::ffff:a.b.c.d`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16` - phân loại theo IPv4 bên trong
/// (chặn đi vòng qua IPv6 tới máy nội bộ).
fn embedded_v4(v6: Ipv6Addr) -> Option<Ipv4Addr> {
    if let Some(v4) = v6.to_ipv4_mapped() {
        return Some(v4);
    }
    let s = v6.segments();
    let o = v6.octets();
    if s[0] == 0x0064 && s[1] == 0xff9b && s[2..6].iter().all(|x| *x == 0) {
        return Some(Ipv4Addr::new(o[12], o[13], o[14], o[15]));
    }
    if s[0] == 0x2002 {
        return Some(Ipv4Addr::new(o[2], o[3], o[4], o[5]));
    }
    None
}

/// Lý do một mục `private_targets` bị từ chối.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetError {
    /// Sai cú pháp, không phải địa chỉ riêng, hoặc địa chỉ cấm.
    Invalid,
    /// Dải rộng hơn `/24` (IPv4) hoặc `/64` (IPv6).
    TooWide,
}

/// Một mục `private_targets` đã kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrivateTarget {
    /// Tên máy chủ cụ thể (chữ thường): được kết nối tới địa chỉ riêng mà CHÍNH tên này phân giải ra.
    Host(String),
    /// Dải địa chỉ riêng (địa chỉ mạng đã chuẩn hoá + độ dài tiền tố).
    Net {
        /// Địa chỉ mạng (các bit ngoài tiền tố bằng 0).
        addr: IpAddr,
        /// Độ dài tiền tố.
        prefix: u8,
    },
}

impl PrivateTarget {
    /// Đọc một mục: `ten.may.chu`, `10.1.2.3`, `10.1.2.0/24`, `fd00:1::/64`. Dạng phải chuẩn (địa chỉ mạng, không bit thừa)
    /// để chuỗi trong gói đã ký đúng là dải được cấp.
    pub fn parse(s: &str) -> Result<Self, TargetError> {
        let (ip_part, prefix) = match s.split_once('/') {
            Some((a, p)) => {
                if p.is_empty() || p.len() > 3 || !p.bytes().all(|c| c.is_ascii_digit()) {
                    return Err(TargetError::Invalid);
                }
                (a, Some(p.parse::<u8>().map_err(|_| TargetError::Invalid)?))
            }
            None => (s, None),
        };
        let Ok(ip) = ip_part.parse::<IpAddr>() else {
            if prefix.is_none() && crate::pack::is_host(s) {
                return Ok(Self::Host(s.to_owned()));
            }
            return Err(TargetError::Invalid);
        };
        let (max, min) = match ip {
            IpAddr::V4(_) => (32, MIN_PREFIX_V4),
            IpAddr::V6(_) => (128, MIN_PREFIX_V6),
        };
        let prefix = prefix.unwrap_or(max);
        if prefix > max {
            return Err(TargetError::Invalid);
        }
        if prefix < min {
            return Err(TargetError::TooWide);
        }
        if mask(ip, prefix) != ip || ip_class(ip, false) != IpClass::Private {
            return Err(TargetError::Invalid);
        }
        Ok(Self::Net { addr: ip, prefix })
    }
}

fn mask(ip: IpAddr, prefix: u8) -> IpAddr {
    match ip {
        IpAddr::V4(v4) => {
            let bits = u32::from(v4);
            let m = u32::MAX.checked_shl(32 - u32::from(prefix)).unwrap_or(0);
            IpAddr::V4(Ipv4Addr::from(bits & m))
        }
        IpAddr::V6(v6) => {
            let bits = u128::from(v6);
            let m = u128::MAX.checked_shl(128 - u32::from(prefix)).unwrap_or(0);
            IpAddr::V6(Ipv6Addr::from(bits & m))
        }
    }
}

fn net_contains(addr: IpAddr, prefix: u8, ip: IpAddr) -> bool {
    let ip = match (addr, ip) {
        (IpAddr::V4(_), IpAddr::V6(v6)) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => return false,
        },
        _ => ip,
    };
    addr.is_ipv4() == ip.is_ipv4() && mask(ip, prefix) == addr
}

/// Kiểm danh sách `private_targets` của một gói (tối đa [`MAX_PRIVATE_TARGETS`], không trùng).
pub fn check_targets(entries: &[String]) -> Result<Vec<PrivateTarget>, TargetError> {
    if entries.len() > MAX_PRIVATE_TARGETS {
        return Err(TargetError::Invalid);
    }
    let mut out: Vec<PrivateTarget> = Vec::with_capacity(entries.len());
    for e in entries {
        let t = PrivateTarget::parse(e)?;
        if out.contains(&t) {
            return Err(TargetError::Invalid);
        }
        out.push(t);
    }
    Ok(out)
}

/// Quyền địa chỉ riêng của một hệ thống. Rỗng = chặn mọi địa chỉ riêng (mặc định).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PrivateAllow(Vec<PrivateTarget>);

impl PrivateAllow {
    /// Từ các mục đã lưu (bỏ qua mục không hợp lệ - kho chỉ chứa mục đã kiểm khi cài gói).
    #[must_use]
    pub fn from_entries(entries: &[String]) -> Self {
        Self(
            entries
                .iter()
                .filter_map(|e| PrivateTarget::parse(e).ok())
                .collect(),
        )
    }

    /// Không có quyền nào.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Được kết nối tới địa chỉ riêng `ip` mà tên `host` phân giải ra? Địa chỉ không thuộc lớp riêng luôn `false`.
    #[must_use]
    pub fn permits(&self, host: &str, ip: IpAddr) -> bool {
        if ip_class(ip, false) != IpClass::Private {
            return false;
        }
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        self.0.iter().any(|t| match t {
            PrivateTarget::Host(h) => *h == host,
            PrivateTarget::Net { addr, prefix } => net_contains(*addr, *prefix, ip),
        })
    }

    /// Khoá ổn định (dùng chung client cho cùng tập quyền).
    #[must_use]
    pub fn key(&self) -> String {
        let mut parts: Vec<String> = self
            .0
            .iter()
            .map(|t| match t {
                PrivateTarget::Host(h) => h.clone(),
                PrivateTarget::Net { addr, prefix } => format!("{addr}/{prefix}"),
            })
            .collect();
        parts.sort();
        parts.join(" ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
    }

    #[test]
    fn class_table() {
        for s in [
            "127.0.0.1",
            "0.0.0.0",
            "0.1.2.3",
            "169.254.169.254",
            "169.254.1.1",
            "224.0.0.1",
            "255.255.255.255",
            "240.0.0.1",
            "192.0.2.1",
            "198.18.0.1",
            "::1",
            "::",
            "fe80::1",
            "ff02::1",
            "fec0::1",
            "2001:db8::1",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
            "64:ff9b::7f00:1",
            "2002:7f00:1::",
        ] {
            assert_eq!(ip_class(ip(s), false), IpClass::Forbidden, "{s}");
        }
        for s in [
            "10.1.2.3",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "100.64.0.1",
            "fd00::1",
            "fc00::1",
            "::ffff:10.0.0.1",
            "64:ff9b::a00:1",
            "2002:c0a8:101::",
        ] {
            assert_eq!(ip_class(ip(s), false), IpClass::Private, "{s}");
        }
        for s in [
            "203.162.4.190",
            "172.32.0.1",
            "100.128.0.1",
            "2402:800::1",
            "8.8.8.8",
        ] {
            assert_eq!(ip_class(ip(s), false), IpClass::Public, "{s}");
        }
        assert_eq!(ip_class(ip("127.0.0.1"), true), IpClass::Public);
        assert_eq!(ip_class(ip("169.254.1.1"), true), IpClass::Forbidden);
    }

    #[test]
    fn target_parsing() {
        assert_eq!(
            PrivateTarget::parse("10.1.2.0/24"),
            Ok(PrivateTarget::Net {
                addr: ip("10.1.2.0"),
                prefix: 24
            })
        );
        assert_eq!(
            PrivateTarget::parse("10.1.2.3"),
            Ok(PrivateTarget::Net {
                addr: ip("10.1.2.3"),
                prefix: 32
            })
        );
        assert_eq!(
            PrivateTarget::parse("fd00:1::/64"),
            Ok(PrivateTarget::Net {
                addr: ip("fd00:1::"),
                prefix: 64
            })
        );
        assert_eq!(
            PrivateTarget::parse("vpdt.noibo.gov.vn"),
            Ok(PrivateTarget::Host("vpdt.noibo.gov.vn".to_owned()))
        );
        for wide in [
            "10.0.0.0/8",
            "10.1.0.0/16",
            "10.1.2.0/23",
            "fd00::/48",
            "fd00::/63",
        ] {
            assert_eq!(PrivateTarget::parse(wide), Err(TargetError::TooWide), "{wide}");
        }
        for bad in [
            "8.8.8.0/24",
            "127.0.0.1",
            "169.254.169.254",
            "10.1.2.1/24",
            "10.1.2.0/33",
            "10.1.2.0/",
            "10.1.2.0/+24",
            "localhost",
            "Vpdt.gov.vn",
            "fe80::/64",
            "",
        ] {
            assert_eq!(PrivateTarget::parse(bad), Err(TargetError::Invalid), "{bad}");
        }
        let many: Vec<String> = (0..17).map(|i| format!("10.0.{i}.0/24")).collect();
        assert_eq!(check_targets(&many), Err(TargetError::Invalid));
        assert_eq!(check_targets(&many[..16]).map(|v| v.len()), Ok(16));
        assert_eq!(
            check_targets(&["10.0.0.0/24".to_owned(), "10.0.0.0/24".to_owned()]),
            Err(TargetError::Invalid)
        );
    }

    #[test]
    fn allow_rules() {
        let a = PrivateAllow::from_entries(&["10.1.2.0/24".to_owned(), "vpdt.noibo.gov.vn".to_owned()]);
        assert!(a.permits("bat-ky.example", ip("10.1.2.77")));
        assert!(a.permits("bat-ky.example", ip("::ffff:10.1.2.77")));
        assert!(!a.permits("bat-ky.example", ip("10.1.3.1")));
        assert!(a.permits("VPDT.noibo.gov.vn.", ip("192.168.5.5")));
        // Không bao giờ mở địa chỉ cấm hoặc coi địa chỉ công khai là "riêng".
        assert!(!a.permits("vpdt.noibo.gov.vn", ip("127.0.0.1")));
        assert!(!a.permits("vpdt.noibo.gov.vn", ip("169.254.169.254")));
        assert!(!a.permits("vpdt.noibo.gov.vn", ip("8.8.8.8")));
        assert!(PrivateAllow::default().is_empty());
        assert!(!PrivateAllow::default().permits("x.vn", ip("10.0.0.1")));
        assert_eq!(a.key(), "10.1.2.0/24 vpdt.noibo.gov.vn");
    }
}
