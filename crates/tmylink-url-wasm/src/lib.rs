//! Vỏ WASM của `tmylink-url`. Bên gọi (TypeScript, `admin/worker/kiem-url.ts`): ghi URL dạng UTF-8 vào vùng đệm tại
//! [`vung_dem`] (tối đa [`CO_DEM`] byte), rồi gọi [`kiem`] với số byte. Một luồng, không cấp phát theo đầu vào.

use std::cell::RefCell;

use tmylink_url::{UrlError, check_publishable};

/// Cỡ vùng đệm: đủ cho 2048 ký tự UTF-8 (giới hạn của bộ kiểm); dài hơn ⇒ sai cú pháp.
pub const CO_DEM: usize = 8192;

thread_local! {
    static DEM: RefCell<[u8; CO_DEM]> = const { RefCell::new([0; CO_DEM]) };
}

/// Địa chỉ vùng đệm trong bộ nhớ WASM.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn vung_dem() -> *mut u8 {
    DEM.with_borrow_mut(|d| d.as_mut_ptr())
}

/// Kiểm `dai` byte đầu vùng đệm: 0 đạt, 1 sai cú pháp, 2 địa chỉ nội bộ, 3 tham số bí mật.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn kiem(dai: usize) -> u32 {
    DEM.with_borrow(|d| {
        let url = d.get(..dai).and_then(|b| std::str::from_utf8(b).ok());
        match url.map_or(Err(UrlError::Format), check_publishable) {
            Ok(()) => 0,
            Err(UrlError::Format) => 1,
            Err(UrlError::Private) => 2,
            Err(UrlError::Secret) => 3,
        }
    })
}
