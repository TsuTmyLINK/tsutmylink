//! Vỏ WASM của `tmylink-attachment` cho `server/src/kiem-tep.ts`. Bên gọi: [`cap`] vùng `tên ++ nội dung`, ghi vào đó, gọi
//! [`kiem`], đọc tên đã làm sạch và MIME, rồi [`xoa`] (ghi đè nội dung bằng 0 - vùng nhớ dùng lại cho yêu cầu sau).
//! Một luồng, một tệp mỗi lúc.

use std::cell::RefCell;

use tmylink_attachment::{AttachmentError, MAX_FILE_BYTES, validate};

/// Tên thô tối đa (byte UTF-8) nhận từ tiêu đề yêu cầu.
pub const TRAN_TEN: usize = 4096;

#[derive(Default)]
struct Vung {
    dem: Vec<u8>,
    ten: usize,
    ten_sach: String,
    mime: &'static str,
}

thread_local! {
    static VUNG: RefCell<Vung> = RefCell::default();
}

/// Cấp vùng cho `ten` + `noi_dung` byte; trả địa chỉ, 0 khi vượt trần.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn cap(ten: usize, noi_dung: usize) -> *mut u8 {
    if ten > TRAN_TEN || noi_dung > MAX_FILE_BYTES {
        return std::ptr::null_mut();
    }
    VUNG.with_borrow_mut(|v| {
        // Một vùng cố định cho mọi tệp: bộ nhớ WASM không bao giờ co lại, cấp lại theo cỡ từng tệp thì phình tới ~120 MiB.
        if v.dem.capacity() == 0 {
            v.dem.reserve_exact(TRAN_TEN + MAX_FILE_BYTES);
        }
        v.dem.clear();
        v.dem.resize(ten + noi_dung, 0);
        v.ten = ten;
        v.dem.as_mut_ptr()
    })
}

/// Kiểm vùng đã ghi: 0 đạt, khác 0 là mã từ chối (bảng `MA_TU_CHOI` ở `kiem-tep.ts`).
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn kiem() -> u32 {
    VUNG.with_borrow_mut(|v| {
        let (ten, noi_dung) = v.dem.split_at(v.ten.min(v.dem.len()));
        let Ok(ten) = std::str::from_utf8(ten) else {
            return ma(AttachmentError::BadName);
        };
        match validate(ten, noi_dung) {
            Ok((sach, loai)) => {
                v.ten_sach = sach;
                v.mime = loai.mime;
                0
            }
            Err(e) => ma(e),
        }
    })
}

const fn ma(e: AttachmentError) -> u32 {
    match e {
        AttachmentError::Empty => 1,
        AttachmentError::TooLarge => 2,
        AttachmentError::BadName => 3,
        AttachmentError::BadType => 4,
        AttachmentError::ActiveContent => 5,
        AttachmentError::Confidential => 6,
        _ => 99,
    }
}

/// Địa chỉ tên đã làm sạch (sau [`kiem`] trả 0).
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn ten_vung() -> *const u8 {
    VUNG.with_borrow(|v| v.ten_sach.as_ptr())
}

/// Số byte của tên đã làm sạch.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn ten_dai() -> usize {
    VUNG.with_borrow(|v| v.ten_sach.len())
}

/// Địa chỉ chuỗi MIME.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn mime_vung() -> *const u8 {
    VUNG.with_borrow(|v| v.mime.as_ptr())
}

/// Số byte của MIME.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn mime_dai() -> usize {
    VUNG.with_borrow(|v| v.mime.len())
}

/// Ghi đè nội dung tệp và tên thô bằng 0; giữ vùng nhớ để dùng lại. Chuỗi tạm lúc làm sạch tên có thể còn trong heap.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn xoa() {
    VUNG.with_borrow_mut(|v| {
        v.dem.fill(0);
        v.ten_sach.clear();
        v.mime = "";
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dua(ten: &[u8], noi_dung: &[u8]) -> u32 {
        assert!(!cap(ten.len(), noi_dung.len()).is_null());
        VUNG.with_borrow_mut(|v| {
            let (a, b) = v.dem.split_at_mut(ten.len());
            a.copy_from_slice(ten);
            b.copy_from_slice(noi_dung);
        });
        kiem()
    }

    #[test]
    fn dat_va_tu_choi_theo_ma() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0";
        assert_eq!(dua("thư mục/Ảnh  chụp.PNG".as_bytes(), png), 0);
        VUNG.with_borrow(|v| {
            assert_eq!(v.ten_sach, "Ảnh chụp.PNG");
            assert_eq!(v.mime, "image/png");
        });
        assert_eq!(dua(b"a.png", b""), 1);
        assert_eq!(dua(b"\xff.png", png), 3);
        assert_eq!(dua(b"a.pdf", png), 4);
        assert_eq!(dua("Tài liệu mật.png".as_bytes(), png), 6);
        xoa();
        VUNG.with_borrow(|v| assert!(v.dem.iter().all(|b| *b == 0) && v.ten_sach.is_empty()));
    }

    #[test]
    fn qua_tran_khong_cap() {
        assert!(cap(1, MAX_FILE_BYTES + 1).is_null());
        assert!(cap(TRAN_TEN + 1, 1).is_null());
    }
}
