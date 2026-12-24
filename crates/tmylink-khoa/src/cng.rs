//! Gọi CNG (`ncrypt.dll`). Mô-đun DUY NHẤT của repo có `unsafe` gọi ra ngoài; mọi con trỏ trỏ vào bộ đệm Rust sống suốt
//! lời gọi, độ dài truyền đúng độ dài bộ đệm, chuỗi UTF-16 có NUL cuối, handle được giải phóng đúng một lần (`Drop`,
//! `NCryptDeleteKey` tự giải phóng handle nên [`Khoa::xoa`] lấy handle ra trước khi gọi).
#![allow(unsafe_code)]

use std::ptr;

use windows_sys::Win32::Foundation::{
    NTE_BAD_KEYSET, NTE_DEVICE_NOT_FOUND, NTE_NOT_FOUND, TBS_E_TPM_NOT_FOUND,
};
use windows_sys::Win32::Security::Cryptography::{
    BCRYPT_ECCPUBLIC_BLOB, BCRYPT_ECDSA_P256_ALGORITHM, MS_KEY_STORAGE_PROVIDER, MS_PLATFORM_CRYPTO_PROVIDER,
    NCRYPT_EXPORT_POLICY_PROPERTY, NCRYPT_KEY_HANDLE, NCRYPT_PERSIST_FLAG, NCRYPT_PROV_HANDLE,
    NCRYPT_SILENT_FLAG, NCryptCreatePersistedKey, NCryptDeleteKey, NCryptExportKey, NCryptFinalizeKey,
    NCryptFreeObject, NCryptOpenKey, NCryptOpenStorageProvider, NCryptSetProperty, NCryptSignHash,
};
use windows_sys::core::{HRESULT, PCWSTR};

use crate::spki::tu_blob_cng;
use crate::{KhoaMoi, LoiKhoa};

/// Thứ tự tìm/sinh khoá: TPM trước, phần mềm sau.
const KHO: [(PCWSTR, bool); 2] = [
    (MS_PLATFORM_CRYPTO_PROVIDER, true),
    (MS_KEY_STORAGE_PROVIDER, false),
];

/// Mã báo máy không có TPM (khác với TPM có nhưng đang lỗi).
const KHONG_CO_TPM: [HRESULT; 2] = [NTE_DEVICE_NOT_FOUND, TBS_E_TPM_NOT_FOUND];

fn ok(r: HRESULT) -> Result<(), LoiKhoa> {
    if r == 0 {
        Ok(())
    } else {
        Err(LoiKhoa::HeThong(r.cast_unsigned()))
    }
}

fn utf16(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

struct Kho(NCRYPT_PROV_HANDLE);

impl Drop for Kho {
    fn drop(&mut self) {
        // SAFETY: handle hợp lệ do NCryptOpenStorageProvider trả, giải phóng đúng một lần.
        unsafe { NCryptFreeObject(self.0) };
    }
}

impl Kho {
    fn mo(ten: PCWSTR) -> Result<Self, LoiKhoa> {
        let mut h: NCRYPT_PROV_HANDLE = 0;
        // SAFETY: `h` là biến cục bộ ghi được; `ten` là hằng UTF-16 có NUL của windows-sys.
        ok(unsafe { NCryptOpenStorageProvider(&raw mut h, ten, 0) })?;
        Ok(Self(h))
    }

    fn mo_khoa(&self, ten: &[u16]) -> Result<Option<Khoa>, LoiKhoa> {
        let mut h: NCRYPT_KEY_HANDLE = 0;
        // SAFETY: `ten` có NUL cuối (utf16), sống suốt lời gọi; `h` ghi được.
        let r = unsafe { NCryptOpenKey(self.0, &raw mut h, ten.as_ptr(), 0, NCRYPT_SILENT_FLAG) };
        if r == NTE_BAD_KEYSET || r == NTE_NOT_FOUND {
            return Ok(None);
        }
        ok(r)?;
        Ok(Some(Khoa(h)))
    }

    /// Sinh khoá bền ECDSA P-256 không xuất được. `phan_cung`: kho TPM - khoá TPM vốn không xuất được và Platform Crypto
    /// Provider có thể từ chối thuộc tính chính sách xuất ⇒ chỉ đặt chính sách với kho phần mềm.
    fn sinh(&self, ten: &[u16], phan_cung: bool) -> Result<Khoa, LoiKhoa> {
        let mut h: NCRYPT_KEY_HANDLE = 0;
        // SAFETY: như `mo_khoa`; thuật toán là hằng của windows-sys.
        ok(unsafe {
            NCryptCreatePersistedKey(
                self.0,
                &raw mut h,
                BCRYPT_ECDSA_P256_ALGORITHM,
                ten.as_ptr(),
                0,
                NCRYPT_SILENT_FLAG,
            )
        })?;
        let k = Khoa(h);
        if !phan_cung {
            // KSP: chính sách xuất = 0 (không xuất được, kể cả dạng bọc). Mặc định cũng 0 nhưng đặt tường minh để không phụ
            // thuộc chính sách nhóm của máy.
            let chinh_sach = 0u32.to_le_bytes();
            // SAFETY: bộ đệm 4 byte sống suốt lời gọi, độ dài khớp.
            ok(unsafe {
                NCryptSetProperty(
                    k.0,
                    NCRYPT_EXPORT_POLICY_PROPERTY,
                    chinh_sach.as_ptr(),
                    4,
                    NCRYPT_PERSIST_FLAG,
                )
            })?;
        }
        // SAFETY: handle khoá hợp lệ chưa hoàn tất.
        ok(unsafe { NCryptFinalizeKey(k.0, NCRYPT_SILENT_FLAG) })?;
        Ok(k)
    }
}

struct Khoa(NCRYPT_KEY_HANDLE);

impl Drop for Khoa {
    fn drop(&mut self) {
        if self.0 != 0 {
            // SAFETY: handle hợp lệ, chưa giải phóng (xoa() đặt 0 trước khi NCryptDeleteKey giải phóng nó).
            unsafe { NCryptFreeObject(self.0) };
        }
    }
}

impl Khoa {
    fn spki(&self) -> Result<Vec<u8>, LoiKhoa> {
        let mut blob = [0u8; 8 + 64];
        let mut cb = 0u32;
        // SAFETY: bộ đệm 72 byte sống suốt lời gọi, truyền đúng độ dài; không khoá bọc, không tham số.
        ok(unsafe {
            NCryptExportKey(
                self.0,
                0,
                BCRYPT_ECCPUBLIC_BLOB,
                ptr::null(),
                blob.as_mut_ptr(),
                72,
                &raw mut cb,
                0,
            )
        })?;
        let dung = blob.get(..cb as usize).ok_or(LoiKhoa::DuLieuSai)?;
        Ok(tu_blob_cng(dung)?.to_vec())
    }

    fn ky(&self, bam: &[u8; 32]) -> Result<[u8; 64], LoiKhoa> {
        let mut ky = [0u8; 64];
        let mut cb = 0u32;
        // SAFETY: băm 32 byte và bộ đệm chữ ký 64 byte sống suốt lời gọi; ECDSA không dùng padding (null).
        ok(unsafe {
            NCryptSignHash(
                self.0,
                ptr::null(),
                bam.as_ptr(),
                32,
                ky.as_mut_ptr(),
                64,
                &raw mut cb,
                NCRYPT_SILENT_FLAG,
            )
        })?;
        if cb == 64 { Ok(ky) } else { Err(LoiKhoa::DuLieuSai) }
    }

    fn xoa(mut self) -> Result<(), LoiKhoa> {
        let h = std::mem::replace(&mut self.0, 0);
        // SAFETY: handle hợp lệ; NCryptDeleteKey giải phóng nó. Đã đặt self.0 = 0 nên Drop không giải phóng lần hai (nếu
        // lời gọi lỗi mà handle chưa được giải phóng thì rò một handle - chấp nhận, an toàn hơn giải phóng hai lần).
        ok(unsafe { NCryptDeleteKey(h, NCRYPT_SILENT_FLAG) })
    }
}

/// Mở khoá ở một kho. Máy không có TPM ⇒ không có khoá ở kho TPM; mọi lỗi khác (TPM bị khoá do thử sai, chưa sẵn sàng...) báo
/// nguyên, nơi gọi tự quyết: [`tim`] không được coi là mất khoá, [`xoa`] thì bỏ qua.
fn mo_o(kho: PCWSTR, ten: &[u16]) -> Result<Option<Khoa>, LoiKhoa> {
    match Kho::mo(kho).and_then(|k| k.mo_khoa(ten)) {
        Err(LoiKhoa::HeThong(ma)) if KHONG_CO_TPM.contains(&ma.cast_signed()) => Ok(None),
        r => r,
    }
}

/// Tìm khoá ở các kho theo thứ tự TPM ⇒ phần mềm. Giới hạn đã biết: khoá cũ trong TPM lúc TPM tạm lỗi không xoá được (xem
/// [`xoa`]) mà sau đó TPM hồi lại ⇒ tìm ra khoá cũ, máy chủ từ chối chữ ký ⇒ kích hoạt lại là hết (không phải lỗ hổng).
fn tim(ten: &[u16]) -> Result<Option<(Khoa, bool)>, LoiKhoa> {
    crate::tim_o(KHO.iter().map(|&(kho, phan_cung)| (phan_cung, mo_o(kho, ten))))
}

pub(crate) fn tao(ten: &str) -> Result<KhoaMoi, LoiKhoa> {
    xoa(ten)?;
    let w = utf16(ten);
    let mut loi = LoiKhoa::KhongCo;
    for (kho, phan_cung) in KHO {
        let sinh = Kho::mo(kho).and_then(|k| k.sinh(&w, phan_cung));
        match sinh.and_then(|khoa| khoa.spki().map(|s| (khoa, s))) {
            Ok((_, spki)) => return Ok(KhoaMoi { spki, phan_cung }),
            // TPM hỏng giữa chừng (đã hoàn tất nhưng không xuất được khoá công khai) ⇒ xoá dở rồi thử kho kế.
            Err(e) => {
                if let Ok(Some(khoa)) = mo_o(kho, &w) {
                    let _ = khoa.xoa();
                }
                loi = e;
            }
        }
    }
    Err(loi)
}

pub(crate) fn ky(ten: &str, bam: &[u8; 32]) -> Result<[u8; 64], LoiKhoa> {
    let (khoa, _) = tim(&utf16(ten))?.ok_or(LoiKhoa::KhongCo)?;
    khoa.ky(bam)
}

pub(crate) fn khoa_cong_khai(ten: &str) -> Result<Option<Vec<u8>>, LoiKhoa> {
    tim(&utf16(ten))?.map(|(k, _)| k.spki()).transpose()
}

/// Xoá ở mọi kho. Khoá TÌM THẤY mà xoá hỏng ⇒ báo lỗi (để `tao` không sinh khoá mới bên cạnh khoá cũ còn sống); kho TPM
/// không mở được ⇒ bỏ qua (rời đơn vị, kích hoạt lại không được kẹt vì TPM).
pub(crate) fn xoa(ten: &str) -> Result<(), LoiKhoa> {
    let w = utf16(ten);
    for (kho, phan_cung) in KHO {
        match mo_o(kho, &w) {
            Ok(Some(khoa)) => khoa.xoa()?,
            Ok(None) => {}
            Err(_) if phan_cung => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}
