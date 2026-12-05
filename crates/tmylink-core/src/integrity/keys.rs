//! Khoá công khai của bản kê phiên bản, ghim lúc dựng (`APP_INTEGRITY.md` mục 2.1).
//!
//! KHÔNG tải JWKS lúc chạy, không biến môi trường/tham số/tệp cấu hình nào thêm được khoá hay đổi URL bản kê: mỗi
//! đường như vậy là một lối vòng qua cổng. Xoay khoá = phát hành bản dựng ghim `kid` mới TRƯỚC khi tsumind.com bắt
//! đầu ký bằng nó.

/// Một khoá Ed25519 ghim: `kid` và 32 byte khoá thô (trường `x` của JWK).
pub type PinnedKey = (&'static str, [u8; 32]);

/// `kid` bản kê đang được ký hôm nay. Khoá này nằm trên máy trước 29/11/2026 nên coi như đã lộ (XK-0001 của tsumind): GỠ khỏi
/// [`PRODUCTION`] ở bản phát hành đầu tiên sau khi tsumind.com báo đã chuyển sang ký bằng [`KID_2026B`] (phiếu HD-0029 mục 2).
pub const KID_2026: &str = "tsu-versions-2026";

/// `kid` khoá xoay thay [`KID_2026`] (công bố trong JWKS 05/12/2026, phiếu HD-0029). Máy chủ chưa ký bằng khoá này cho tới khi các
/// app đã phát hành bản ghim cả hai.
pub const KID_2026B: &str = "tsu-versions-2026b";

/// Khoá production: `x` của `https://tsumind.com/.well-known/tsudev/versions-jwks.json` (`tsu-versions-2026` đọc 03/12/2026, trùng TMNC-EXCEPTION: đường bản kê đang phục vụ; /.well-known/tsumind/ còn 404 (PLAN HD-0007)
/// khoá `tsucwico` ghim từ 27/11; `tsu-versions-2026b` đọc 05/12/2026, khớp phiếu HD-0029). `data/versions/jwks.json` là bản chép
/// tệp đó - test đỏ khi hai nơi lệch nhau.
pub const PRODUCTION: &[PinnedKey] = &[
    (
        KID_2026,
        [
            0x95, 0xdd, 0x5f, 0x16, 0x80, 0x5d, 0x5a, 0x66, 0x14, 0xfe, 0x24, 0xca, 0x12, 0xaf, 0x3f, 0xd3,
            0x1f, 0xb4, 0x28, 0x15, 0x8e, 0xa3, 0x65, 0x36, 0x28, 0x92, 0x15, 0x2c, 0xbf, 0x13, 0x54, 0x12,
        ],
    ),
    (
        KID_2026B,
        [
            0xe9, 0x62, 0xfe, 0xc2, 0x87, 0x26, 0x84, 0x92, 0xbf, 0x50, 0xb2, 0x30, 0xcb, 0xd5, 0x14, 0x71,
            0xe7, 0x40, 0x29, 0x3e, 0x63, 0x25, 0x9d, 0xed, 0x10, 0x89, 0x62, 0xca, 0xd5, 0x64, 0xe2, 0xad,
        ],
    ),
];

/// Khoá updater của Tsu Tmy LINK (ADR-0011 mục 2.3, 5): ký mô tả gói `_update-<nền tảng>-<kiến trúc>.json` của từng Release.
/// Khoá riêng chỉ nằm ở GitHub Environment `release` (tạo 04/12/2026); `data/updater/jwks.json` là bản chép khoá công khai. Mô tả gói
/// ký bằng khoá khác bị từ chối, giao diện đưa **Tải thủ công**: thà không cập nhật hơn chạy một tệp chưa kiểm được.
pub const UPDATER: &[PinnedKey] = &[(
    "tmylink-updater-2026",
    [
        0xe2, 0x33, 0x35, 0x38, 0x30, 0x65, 0x15, 0x61, 0x1e, 0x86, 0x54, 0x17, 0x6b, 0xaa, 0xfb, 0x97, 0xd8,
        0x65, 0x91, 0x9c, 0xb7, 0x83, 0xe1, 0xc4, 0xac, 0x81, 0x92, 0x11, 0x56, 0xc9, 0x0e, 0x8f,
    ],
)];

/// Khoá của `kid`, nếu đã ghim.
#[must_use]
pub fn find<'a>(keys: &'a [PinnedKey], kid: &str) -> Option<&'a [u8; 32]> {
    keys.iter().find(|(k, _)| *k == kid).map(|(_, key)| key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;

    const JWKS: &str = include_str!("../../../../data/versions/jwks.json");

    #[test]
    fn khoa_ghim_khop_jwks_cong_bo() {
        let jwks: serde_json::Value = serde_json::from_str(JWKS).unwrap();
        let keys = jwks["keys"].as_array().unwrap();
        assert_eq!(keys.len(), PRODUCTION.len(), "mọi khoá công bố đều được ghim");
        for jwk in keys {
            assert_eq!(jwk["kty"], "OKP");
            assert_eq!(jwk["crv"], "Ed25519");
            assert_eq!(jwk["alg"], "EdDSA");
            let kid = jwk["kid"].as_str().unwrap();
            let x = URL_SAFE_NO_PAD.decode(jwk["x"].as_str().unwrap()).unwrap();
            assert_eq!(
                find(PRODUCTION, kid).map(<[u8; 32]>::as_slice),
                Some(x.as_slice()),
                "khoá ghim cho `{kid}` lệch data/versions/jwks.json"
            );
        }
    }

    /// `data/updater/jwks.json` (do `scripts/tao-khoa-updater.sh` ghi) là danh sách workflow phát hành dùng để chặn khoá lạ: lệch với
    /// khoá ghim ở đây nghĩa là Release ký xong mà không bản app nào cập nhật được.
    #[test]
    fn khoa_updater_ghim_khop_jwks() {
        let jwks: serde_json::Value =
            serde_json::from_str(include_str!("../../../../data/updater/jwks.json")).unwrap();
        let keys = jwks["keys"].as_array().unwrap();
        assert_eq!(
            keys.len(),
            UPDATER.len(),
            "khoá updater công bố và khoá ghim lệch nhau"
        );
        for jwk in keys {
            let x = URL_SAFE_NO_PAD.decode(jwk["x"].as_str().unwrap()).unwrap();
            let kid = jwk["kid"].as_str().unwrap();
            assert_eq!(
                find(UPDATER, kid).map(<[u8; 32]>::as_slice),
                Some(x.as_slice()),
                "{kid}"
            );
        }
    }

    #[test]
    fn kid_la_khong_co_khoa() {
        assert!(find(PRODUCTION, "tsu-versions-2025").is_none());
        assert!(find(PRODUCTION, "").is_none());
    }
}
