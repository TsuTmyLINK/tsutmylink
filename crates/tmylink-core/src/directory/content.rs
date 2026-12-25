//! Lược đồ nhóm/mục của bản phát Danh bạ (ADR-0019 mục 2.4 điểm 5-6), kiểm SAU khi chữ ký đã đạt.
//!
//! Khớp `kiemNoiDung` ở `admin/ky/luat.ts` về hình dạng (không trường lạ: bản phát không bật được giám sát, không khai được dải IP
//! riêng), khoá, độ dài, ký tự cấm và URL (chính bộ kiểm `tmylink_url::check_publishable` mà máy chủ chạy qua WASM). Riêng `thu_tu`
//! chỉ dùng để xếp, không đòi liền mạch: lệch thứ tự không phải lỗ hổng, không đáng bỏ cả bản. Một mục sai ⇒ bỏ CẢ bản (giữ bản tốt
//! cuối): bản đã ký mà sai luật nghĩa là máy chủ có lỗi hoặc bị chiếm, không nên hiện một nửa.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use unicode_normalization::is_nfc;

use super::{Rejected, Release};

/// Trần số nhóm (khớp `NHOM_TOI_DA`).
pub const MAX_GROUPS: usize = 200;
/// Trần số mục (khớp `MUC_TOI_DA`).
pub const MAX_ENTRIES: usize = 2000;

/// Một nhóm của Danh bạ hệ thống.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Group {
    /// Khoá ổn định `[a-z0-9-]{1,64}` (dùng để ghép với dữ liệu trên máy).
    pub khoa: String,
    /// Tên hiển thị.
    pub ten: String,
    /// Tên biểu tượng `[a-z0-9_]{0,100}` (app tự ánh xạ; tên lạ ⇒ biểu tượng mặc định).
    pub bieu_tuong: String,
    /// Thứ tự hiển thị.
    pub thu_tu: u32,
}

/// Một mục (liên kết) của Danh bạ hệ thống. Không có cờ giám sát, không dải IP: những thứ đó chỉ người dùng bật trên máy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    /// Khoá ổn định `[a-z0-9-]{1,64}`.
    pub khoa: String,
    /// Khoá nhóm chứa mục, `None` = không nhóm (trường bắt buộc có mặt, kể cả khi `null`, như máy chủ).
    #[serde(deserialize_with = "Option::deserialize")]
    pub nhom: Option<String>,
    /// Tên hiển thị.
    pub ten: String,
    /// Mô tả.
    pub mo_ta: String,
    /// Liên kết (đã qua `check_publishable`, gồm trần 2048 ký tự; không đếm byte kẻo chặt hơn máy chủ với URL có dấu).
    pub url: String,
    /// Từ khoá tìm kiếm.
    pub tu_khoa: Vec<String>,
    /// Hệ thống dùng đăng nhập một lần.
    pub sso: bool,
    /// Thứ tự trong nhóm.
    pub thu_tu: u32,
}

/// Danh bạ đã kiểm đủ: chữ ký, phong bì, lược đồ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Directory {
    /// Số phát hành.
    pub number: u64,
    /// Thời điểm phát (ISO 8601 UTC).
    pub issued_at: String,
    /// Các nhóm theo thứ tự trong tệp.
    pub groups: Vec<Group>,
    /// Các mục theo thứ tự trong tệp.
    pub entries: Vec<Entry>,
}

/// Kiểm lược đồ của một bản phát đã qua chữ ký.
pub fn parse(release: Release) -> Result<Directory, Rejected> {
    if release.groups.len() > MAX_GROUPS || release.entries.len() > MAX_ENTRIES {
        return Err(Rejected::BadContent);
    }
    let groups: Vec<Group> = typed(release.groups)?;
    let entries: Vec<Entry> = typed(release.entries)?;

    let mut group_keys = HashSet::with_capacity(groups.len());
    for g in &groups {
        let ok = is_key(&g.khoa)
            && group_keys.insert(g.khoa.as_str())
            && is_text(&g.ten, 1, 200)
            && g.bieu_tuong.len() <= 100
            && g.bieu_tuong
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
        if !ok {
            return Err(Rejected::BadContent);
        }
    }
    let mut entry_keys = HashSet::with_capacity(entries.len());
    for e in &entries {
        let mut words = HashSet::with_capacity(e.tu_khoa.len());
        let ok = is_key(&e.khoa)
            && entry_keys.insert(e.khoa.as_str())
            && e.nhom.as_deref().is_none_or(|k| group_keys.contains(k))
            && is_text(&e.ten, 1, 200)
            && is_text(&e.mo_ta, 0, 4000)
            && e.tu_khoa.len() <= 20
            && e.tu_khoa
                .iter()
                .all(|w| is_text(w, 1, 60) && words.insert(w.as_str()))
            && is_nfc(&e.url)
            && !e.url.chars().any(is_hidden)
            && tmylink_url::check_publishable(&e.url).is_ok();
        if !ok {
            return Err(Rejected::BadContent);
        }
    }
    Ok(Directory {
        number: release.number,
        issued_at: release.issued_at,
        groups,
        entries,
    })
}

fn typed<T: serde::de::DeserializeOwned>(items: Vec<Value>) -> Result<Vec<T>, Rejected> {
    items
        .into_iter()
        .map(|v| serde_json::from_value(v).map_err(|_| Rejected::BadContent))
        .collect()
}

fn is_key(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Chuỗi hiển thị: NFC, không khoảng trắng hai đầu, độ dài tính theo ký tự, không ký tự điều khiển/định hướng/độ rộng 0
/// (khớp `chuHienThiHopLe`; nửa cặp thay thế không tồn tại trong `str` của Rust).
fn is_text(s: &str, min: usize, max: usize) -> bool {
    let len = s.chars().count();
    (min..=max).contains(&len) && s.trim() == s && is_nfc(s) && !s.chars().any(is_hidden)
}

/// Ký tự điều khiển, định hướng hoặc vô hình (khớp `KY_TU_CAM` trong admin/ky/luat.ts; đổi một bên phải đổi cả hai).
fn is_hidden(c: char) -> bool {
    c.is_control()
        || matches!(c,
            '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}'
            | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}'
            | '\u{2800}' | '\u{3164}' | '\u{fe00}'..='\u{fe0e}' | '\u{feff}' | '\u{ffa0}' | '\u{fff0}'..='\u{fffb}'
            | '\u{1d173}'..='\u{1d17a}' | '\u{e0000}'..='\u{e0fff}')
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use serde_json::json;

    fn group() -> Value {
        json!({ "khoa": "g1", "ten": "Cổng thông tin", "bieu_tuong": "globe", "thu_tu": 0 })
    }

    fn entry() -> Value {
        json!({ "khoa": "m1", "nhom": "g1", "ten": "Cổng tỉnh", "mo_ta": "", "url": "https://example.gov.vn/",
                "tu_khoa": ["cổng"], "sso": false, "thu_tu": 0 })
    }

    fn release(groups: Vec<Value>, entries: Vec<Value>) -> Release {
        Release {
            number: 1,
            issued_at: "2026-12-17T03:00:00Z".into(),
            groups,
            entries,
        }
    }

    fn with(base: Value, key: &str, v: Value) -> Value {
        let mut o = base;
        o[key] = v;
        o
    }

    /// Ký tự vô hình/định hướng ở tên và liên kết, liên kết chưa ở dạng NFC ⇒ bỏ cả bản (cùng danh sách với admin/test/ky.test.ts).
    #[test]
    fn ky_tu_vo_hinh_va_lien_ket_chua_nfc() {
        let doc = |k: &str, v: String| parse(release(vec![group()], vec![with(entry(), k, json!(v))]));
        for c in [
            '\u{ad}',
            '\u{34f}',
            '\u{61c}',
            '\u{115f}',
            '\u{17b4}',
            '\u{180e}',
            '\u{200b}',
            '\u{2028}',
            '\u{202e}',
            '\u{2066}',
            '\u{2800}',
            '\u{3164}',
            '\u{fe00}',
            '\u{feff}',
            '\u{ffa0}',
            '\u{fffb}',
            '\u{1d173}',
            '\u{e0041}',
        ] {
            assert!(doc("ten", format!("Cổng{c}tỉnh")).is_err(), "{c:?}");
            assert!(
                doc("url", format!("https://example.gov.vn/a{c}b")).is_err(),
                "{c:?}"
            );
        }
        assert!(doc("url", "https://example.gov.vn/?q=a\u{37e}token=abc".into()).is_err());
        assert!(doc("url", "https://example.gov.vn/?q=hồ".into()).is_ok());
    }

    #[test]
    fn hop_le() {
        let d = parse(release(
            vec![group()],
            vec![entry(), with(entry(), "khoa", json!("m2"))],
        ))
        .unwrap();
        assert_eq!(d.entries.len(), 2);
        assert_eq!(d.groups[0].khoa, "g1");
    }

    #[test]
    fn muc_khong_nhom_hop_le() {
        assert!(parse(release(vec![], vec![with(entry(), "nhom", Value::Null)])).is_ok());
    }

    /// Mỗi ca sai một điểm ⇒ bỏ cả bản. Trường giám sát/IP (`giam_sat`, `dai_ip`) là trường lạ ⇒ bị chặn ở hình dạng.
    #[test]
    #[allow(clippy::too_many_lines)]
    fn moi_ca_sai_bi_bo_ca_ban() {
        let g = group;
        let e = entry;
        let cases: Vec<(&str, Vec<Value>, Vec<Value>)> = vec![
            (
                "bat-giam-sat",
                vec![g()],
                vec![with(e(), "giam_sat", json!(true))],
            ),
            (
                "dai-ip",
                vec![g()],
                vec![with(e(), "dai_ip", json!(["10.0.0.0/8"]))],
            ),
            ("nhom-truong-la", vec![with(g(), "mau", json!("đỏ"))], vec![]),
            (
                "thieu-truong",
                vec![g()],
                vec![{
                    let mut x = e();
                    x.as_object_mut().unwrap().remove("sso");
                    x
                }],
            ),
            ("khoa-hoa", vec![g()], vec![with(e(), "khoa", json!("M1"))]),
            ("khoa-rong", vec![g()], vec![with(e(), "khoa", json!(""))]),
            ("khoa-trung", vec![g()], vec![e(), e()]),
            ("nhom-trung", vec![g(), g()], vec![]),
            ("nhom-khong-co", vec![g()], vec![with(e(), "nhom", json!("g9"))]),
            ("ten-rong", vec![g()], vec![with(e(), "ten", json!(""))]),
            (
                "ten-khoang-trang",
                vec![g()],
                vec![with(e(), "ten", json!(" Cổng"))],
            ),
            (
                "ten-nfd",
                vec![g()],
                vec![with(e(), "ten", json!("Co\u{0302}\u{0309}ng"))],
            ),
            (
                "ten-dao-chieu",
                vec![g()],
                vec![with(e(), "ten", json!("Cổng\u{202e}gnoc"))],
            ),
            (
                "ten-dieu-khien",
                vec![g()],
                vec![with(e(), "ten", json!("Cổng\u{7}"))],
            ),
            (
                "ten-qua-dai",
                vec![g()],
                vec![with(e(), "ten", json!("a".repeat(201)))],
            ),
            (
                "mo-ta-qua-dai",
                vec![g()],
                vec![with(e(), "mo_ta", json!("a".repeat(4001)))],
            ),
            (
                "tu-khoa-trung",
                vec![g()],
                vec![with(e(), "tu_khoa", json!(["a", "a"]))],
            ),
            ("tu-khoa-rong", vec![g()], vec![with(e(), "tu_khoa", json!([""]))]),
            (
                "tu-khoa-qua-nhieu",
                vec![g()],
                vec![with(
                    e(),
                    "tu_khoa",
                    json!((0..21).map(|i| i.to_string()).collect::<Vec<_>>()),
                )],
            ),
            (
                "url-http",
                vec![g()],
                vec![with(e(), "url", json!("http://example.gov.vn/"))],
            ),
            (
                "url-ip-rieng",
                vec![g()],
                vec![with(e(), "url", json!("https://10.0.0.1/"))],
            ),
            (
                "url-noi-bo",
                vec![g()],
                vec![with(e(), "url", json!("https://may.local/"))],
            ),
            (
                "url-token",
                vec![g()],
                vec![with(e(), "url", json!("https://example.gov.vn/?token=abc"))],
            ),
            (
                "url-javascript",
                vec![g()],
                vec![with(e(), "url", json!("javascript:alert(1)"))],
            ),
            (
                "url-qua-dai",
                vec![g()],
                vec![with(
                    e(),
                    "url",
                    json!(format!("https://example.gov.vn/{}", "a".repeat(2048))),
                )],
            ),
            (
                "bieu-tuong-la",
                vec![with(g(), "bieu_tuong", json!("<svg>"))],
                vec![],
            ),
            ("sso-chuoi", vec![g()], vec![with(e(), "sso", json!("co"))]),
            ("thu-tu-am", vec![g()], vec![with(e(), "thu_tu", json!(-1))]),
            ("muc-khong-phai-doi-tuong", vec![g()], vec![json!("m1")]),
        ];
        for (name, gs, es) in cases {
            assert_eq!(
                parse(release(gs, es)).unwrap_err(),
                Rejected::BadContent,
                "{name}"
            );
        }
    }

    #[test]
    fn thieu_truong_nhom_bi_bo_va_url_co_dau_dem_theo_ky_tu() {
        let mut e = entry();
        e.as_object_mut().unwrap().remove("nhom");
        assert_eq!(
            parse(release(vec![group()], vec![e])).unwrap_err(),
            Rejected::BadContent
        );
        // 1523 ký tự nhưng hơn 2048 byte: máy chủ nhận thì app cũng phải nhận.
        let url = format!("https://example.gov.vn/{}", "ế".repeat(1500));
        assert!(parse(release(vec![group()], vec![with(entry(), "url", json!(url))])).is_ok());
    }

    #[test]
    fn qua_nhieu_muc() {
        let es: Vec<Value> = (0..=MAX_ENTRIES)
            .map(|i| with(entry(), "khoa", json!(format!("m{i}"))))
            .collect();
        assert_eq!(
            parse(release(vec![group()], es)).unwrap_err(),
            Rejected::BadContent
        );
    }
}
