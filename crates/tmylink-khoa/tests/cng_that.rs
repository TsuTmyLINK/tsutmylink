//! Chạy CNG THẬT trên Windows (CI `rust.yml` job `khoa-windows`): sinh khoá ⇒ SPKI ⇒ ký ⇒ kiểm chữ ký bằng thư viện độc lập
//! (aws-lc-rs) ⇒ xoá ⇒ hết khoá. Máy CI thường không có TPM ⇒ đi nhánh kho phần mềm KSP; máy có TPM đi nhánh TPM.
#![cfg(windows)]

use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey};
use tmylink_khoa::{LoiKhoa, khoa_cong_khai, ky, spki::DO_DAI_SPKI, tao, xoa};

#[test]
fn tao_ky_kiem_xoa_that() {
    let ten = format!("tmylink.test.{}", std::process::id());
    let moi = tao(&ten).unwrap();
    assert_eq!(moi.spki.len(), DO_DAI_SPKI);
    println!("khoá trong TPM: {}", moi.phan_cung);
    assert_eq!(khoa_cong_khai(&ten), Ok(Some(moi.spki.clone())));

    let du_lieu = b"tmylink-thach-thuc-v1\nthu";
    let chu_ky = ky(&ten, du_lieu).unwrap();
    // Điểm không nén `04 || X || Y` nằm cuối SPKI.
    let diem = &moi.spki[DO_DAI_SPKI - 65..];
    assert!(
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, diem)
            .verify(du_lieu, &chu_ky)
            .is_ok()
    );
    assert!(
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, diem)
            .verify(b"khac", &chu_ky)
            .is_err()
    );

    // Tạo lại cùng tên ⇒ khoá MỚI (khoá cũ bị xoá).
    let moi2 = tao(&ten).unwrap();
    assert_ne!(moi2.spki, moi.spki);

    assert_eq!(xoa(&ten), Ok(()));
    // Kho TPM của máy báo lỗi (máy ảo CI) ⇒ không kết luận được là hết khoá, phải ra lỗi hệ thống chứ không ra khoá.
    let con = khoa_cong_khai(&ten);
    println!("sau khi xoá: {con:?}");
    assert!(matches!(con, Ok(None) | Err(LoiKhoa::HeThong(_))), "{con:?}");
    let ky_lai = ky(&ten, du_lieu);
    assert!(
        matches!(ky_lai, Err(LoiKhoa::KhongCo | LoiKhoa::HeThong(_))),
        "{ky_lai:?}"
    );
    // Xoá khi không còn ⇒ vẫn Ok.
    assert_eq!(xoa(&ten), Ok(()));
}
