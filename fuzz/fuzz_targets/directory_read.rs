//! Bản phát Danh bạ bất kỳ (ADR-0019 mục 2.4 điểm 3, THREAT_MODEL T43-T44): bộ kiểm chữ ký + phong bì + lược đồ nhóm/mục + kho bản
//! tốt cuối không được hoảng hay treo. Ký lại byte đầu vào bằng khoá thử cố định để fuzz đi qua bước chữ ký tới phần đọc JSON (với
//! khoá production thì mọi đầu vào dừng ở chữ ký).
#![no_main]

use ed25519_dalek::{Signer, SigningKey};
use libfuzzer_sys::fuzz_target;
use tmylink_core::directory::{KeyRing, Store, content, verify};

fuzz_target!(|data: &[u8]| {
    let key = SigningKey::from_bytes(&[7u8; 32]);
    let ring = KeyRing {
        primary: ("fuzz", key.verifying_key().to_bytes()),
        backup: None,
    };
    // Nhánh 1: byte thô làm cả tệp (đường production thật).
    let _ = verify(data, &[ring.primary]);
    // Nhánh 2: byte thô làm phần JSON, chữ ký đúng ⇒ phong bì + lược đồ.
    let mut file = key.sign(data).to_bytes().to_vec();
    file.extend_from_slice(data);
    if let Ok((_, r)) = verify(&file, &[ring.primary]) {
        // Nhánh 3: chỉ bản qua lược đồ mới vào kho trên đĩa (ít lượt, giữ tốc độ fuzz).
        if content::parse(r).is_ok() {
            let dir = std::env::temp_dir().join(format!("tmylink-fuzz-danhba-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            let store = Store::new(&dir, ring);
            let _ = store.offer(&file);
            let _ = store.current(Some(&file));
        }
    }
});
