//! Đồng bộ thiết bị qua TsuLink (P7, ADR-0008, `LOCAL_SYNC.md`): ghép đôi QR / so mã số, cổng đồng bộ chỉ mở khi
//! màn "Đồng bộ thiết bị" đang mở (L4), khám phá trong mạng nội bộ, đồng bộ delta theo HLC.
//!
//! - [`LinkHandle`] bọc `Node` của tsulink đặt trên CHÍNH kho mã hoá của [`DirectoryHandle`] (`CoreRowStore`) - không
//!   có bản sao dữ liệu rõ. Mỗi kho chỉ MỘT `LinkHandle` sống cùng lúc (giao diện giữ một bản, mở khi vào màn).
//! - Danh tính thiết bị (chứng thư + khoá riêng P-256) và khoá kho đồng bộ 32 byte do Dart giữ trong kho bí mật hệ điều
//!   hành; khoá đi qua cầu dưới dạng byte và bị xoá khỏi bộ nhớ Rust ngay sau khi mở `Node` (như khoá CSDL, ADR-0006 mục 3).
//! - `data_dir` (danh sách thiết bị đã ghép, `docs/`, `blobs/`) MÃ HOÁ có xác thực bằng khoá kho (tsulink ADR-0007,
//!   HD-0020); thư mục rõ của bản cũ tự chuyển ở lần mở đầu.
//! - Mọi lời gọi mạng chạy trên runtime của tsulink; hàm ở đây chỉ chờ kết quả. Huỷ bằng [`LinkCancel`].
//! - Lỗi trả mã ổn định `link.*`; chi tiết KHÔNG kèm địa chỉ, vân tay hay nội dung bản ghi.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use flutter_rust_bridge::frb;
use tmylink_link::{CoreRowStore, StorageKey, open_node};
use tsulink::Error as LinkError;
use tsulink::devices::PairedDevice;
use tsulink::identity::DeviceIdentity;
use tsulink::node::{
    CancelToken, DiscoveryHandle, Node, PairingHostHandle, SasHandle, SyncListener, local_ips,
};
use zeroize::Zeroizing;

use super::directory::DirectoryHandle;
use super::error::{ApiError, ApiResult};

/// Tên hiển thị dài nhất gửi sang máy kia (tsulink cắt ở 64 ký tự).
pub const MAX_ALIAS_CHARS: usize = 64;
/// Thời gian chờ so mã số dài nhất (giây) - mã QR tự hết hạn sau 120 giây.
pub const MAX_SAS_WAIT_SECS: u32 = 600;
/// Cạnh ảnh lớn nhất nhận để tìm mã QR (điểm ảnh).
pub const MAX_SCAN_SIDE: u32 = 4096;

impl From<LinkError> for ApiError {
    fn from(e: LinkError) -> Self {
        // Chi tiết cố định: biến thể của tsulink có thể kèm địa chỉ IP hoặc thông điệp TLS.
        let (code, detail) = match e {
            LinkError::Malformed(_) | LinkError::BadFingerprint => ("link.bad_qr", "mã ghép đôi sai khuôn"),
            LinkError::PublicAddress(_) => ("link.public_address", "địa chỉ không thuộc mạng nội bộ"),
            LinkError::Expired => ("link.expired", "mã ghép đôi đã hết hạn"),
            LinkError::Rng | LinkError::Identity => ("link.identity", "danh tính thiết bị không dùng được"),
            LinkError::Tls(_) => ("link.tls", "bắt tay mã hoá thất bại hoặc vân tay không khớp"),
            LinkError::Io(std::io::ErrorKind::AddrNotAvailable) => {
                ("link.no_network", "không có mạng nội bộ")
            }
            LinkError::Io(_) => ("link.network", "lỗi mạng"),
            LinkError::Timeout => ("link.timeout", "quá thời hạn kết nối"),
            LinkError::IdleTimeout => ("link.idle", "cổng đồng bộ đã đóng sau 10 phút không dùng"),
            LinkError::Backup(_) => ("link.backup_invalid", "tệp sao lưu hỏng hoặc không khớp app"),
            LinkError::WrongPassword => ("link.backup_password", "mật khẩu sao lưu không đúng"),
            LinkError::WeakPassword => ("link.backup_weak", "mật khẩu sao lưu quá ngắn"),
            LinkError::Locked(_) => ("link.locked", "tạm khoá ghép đôi sau nhiều lần sai"),
            LinkError::PairingRejected => ("link.rejected", "ghép đôi bị từ chối"),
            LinkError::Protocol(_) => ("link.protocol", "máy kia không nói đúng giao thức"),
            LinkError::SchemaMismatch { .. } => (
                "link.schema_mismatch",
                "khác phiên bản dữ liệu - cần cập nhật app",
            ),
            LinkError::ClockSkew => ("link.clock_skew", "đồng hồ hai thiết bị lệch quá 1 giờ"),
            LinkError::Corrupt(_) => ("link.corrupt", "dữ liệu nhận về không hợp lệ"),
            LinkError::Cancelled => ("link.cancelled", "đã huỷ"),
            LinkError::InvalidInput(_) => ("link.invalid", "tham số không hợp lệ"),
            LinkError::Closed => ("link.closed", "phiên đã đóng"),
            LinkError::Internal => ("link.internal", "lỗi nội bộ của thư viện đồng bộ"),
            LinkError::StorageKey => (
                "link.storage_key",
                "khoá kho đồng bộ không khớp - cần ghép đôi lại các thiết bị",
            ),
            LinkError::StorageKeyRequired => (
                "link.storage_key_required",
                "kho đồng bộ đã mã hoá, thiếu khoá kho",
            ),
            #[allow(unreachable_patterns)]
            _ => ("link.other", "lỗi đồng bộ"),
        };
        ApiError::new(code, detail)
    }
}

/// Danh tính thiết bị mới (Dart lưu `cert_der` + `key_pkcs8_der` vào kho bí mật, KHÔNG ghi ra tệp).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceIdentityDto {
    /// Chứng thư X.509 tự ký (DER).
    pub cert_der: Vec<u8>,
    /// Khoá riêng ECDSA P-256 (PKCS#8 DER).
    pub key_pkcs8_der: Vec<u8>,
    /// Vân tay SHA-256 của chứng thư (64 hex HOA).
    pub fingerprint: String,
}

/// Sinh danh tính thiết bị (một lần mỗi bản cài).
pub fn link_generate_identity() -> ApiResult<DeviceIdentityDto> {
    let id = DeviceIdentity::generate()?;
    Ok(DeviceIdentityDto {
        cert_der: id.cert_der().to_vec(),
        key_pkcs8_der: id.key_pkcs8_der().to_vec(),
        fingerprint: id.fingerprint().to_owned(),
    })
}

/// Sinh khoá kho đồng bộ 32 byte (một lần mỗi bản cài; Dart lưu vào kho bí mật hệ điều hành, KHÔNG ghi ra tệp).
/// Mất khoá ⇒ mất danh sách thiết bị đã ghép đôi (dữ liệu nghiệp vụ ở kho SQLCipher không ảnh hưởng).
pub fn link_generate_storage_key() -> ApiResult<Vec<u8>> {
    Ok(StorageKey::generate()?.as_bytes().to_vec())
}

/// Thiết bị đã ghép đôi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairedDeviceDto {
    /// Vân tay (64 hex HOA).
    pub fingerprint: String,
    /// Tên máy kia tự khai - chỉ để hiện, không dùng để xác thực.
    pub alias: String,
    /// Thời điểm ghép đôi (giây Unix).
    pub paired_at: u64,
    /// Lần đồng bộ gần nhất (giây Unix); bằng `paired_at` khi chưa đồng bộ.
    pub last_sync_at: u64,
}

fn device_dto(d: PairedDevice) -> PairedDeviceDto {
    PairedDeviceDto {
        fingerprint: d.fingerprint,
        alias: d.alias,
        paired_at: d.paired_at,
        last_sync_at: d.last_sync_at,
    }
}

/// Kết quả một phiên đồng bộ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncReportDto {
    /// Vân tay máy kia.
    pub peer: String,
    /// Tên máy kia (theo danh sách đã ghép đôi).
    pub peer_alias: String,
    /// Số bản ghi nhận về và đã thắng (0 = hai máy đã khớp).
    pub rows: u32,
}

/// Thiết bị nghe thấy trong mạng nội bộ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveredPeerDto {
    /// Vân tay (CHƯA xác thực - chỉ xác thực khi bắt tay mTLS).
    pub fingerprint: String,
    /// Tên máy kia tự khai.
    pub alias: String,
    /// Địa chỉ cổng đồng bộ `IP:cổng`.
    pub addr: String,
    /// Đã ghép đôi (chỉ thiết bị đã ghép đôi mới đồng bộ được - L2).
    pub paired: bool,
}

/// Nút huỷ cho một thao tác đang chờ (ghép đôi, chờ kết nối, đồng bộ).
#[frb(opaque)]
#[derive(Debug, Clone, Default)]
pub struct LinkCancel(CancelToken);

impl LinkCancel {
    /// Nút mới.
    #[frb(sync)]
    #[must_use]
    pub fn new() -> Self {
        Self(CancelToken::new())
    }

    /// Huỷ (gọi nhiều lần không sao).
    #[frb(sync)]
    pub fn cancel(&self) {
        self.0.cancel();
    }

    /// Đã huỷ chưa.
    #[frb(sync)]
    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        self.0.is_cancelled()
    }
}

fn parse_addr(addr: &str) -> ApiResult<SocketAddr> {
    addr.trim()
        .parse()
        .map_err(|_| ApiError::new("link.bad_address", "địa chỉ phải có dạng IP:cổng"))
}

fn clean_alias(alias: &str) -> String {
    let a: String = alias
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_ALIAS_CHARS)
        .collect();
    let a = a.trim();
    if a.is_empty() {
        "Tsu Tmy LINK".to_owned()
    } else {
        a.to_owned()
    }
}

/// `Node` TsuLink trên kho của app.
#[frb(opaque)]
#[derive(Debug, Clone)]
pub struct LinkHandle {
    node: Arc<Node>,
}

impl LinkHandle {
    /// Mở `Node` trên kho đang mở. `data_dir` chỉ chứa danh sách thiết bị đã ghép đôi (mã hoá bằng `storage_key`).
    /// Sai khoá kho ⇒ `link.storage_key`.
    pub fn open(
        directory: &DirectoryHandle,
        data_dir: String,
        alias: String,
        storage_key: Vec<u8>,
        cert_der: Vec<u8>,
        key_pkcs8_der: Vec<u8>,
    ) -> ApiResult<LinkHandle> {
        let key = Zeroizing::new(key_pkcs8_der);
        let storage_key = StorageKey::from_bytes(&Zeroizing::new(storage_key))?;
        let dir = PathBuf::from(data_dir);
        std::fs::create_dir_all(&dir)
            .map_err(|_| ApiError::new("link.storage", "không tạo được thư mục đồng bộ"))?;
        let rows = Arc::new(CoreRowStore::new(directory.store.clone())?);
        let node = open_node(dir, &clean_alias(&alias), rows, &storage_key, &cert_der, &key)?;
        Ok(Self { node })
    }

    /// Vân tay máy này (64 hex HOA).
    #[frb(sync)]
    #[must_use]
    pub fn fingerprint(&self) -> String {
        self.node.fingerprint().to_owned()
    }

    /// Tên máy này gửi sang máy kia.
    #[frb(sync)]
    #[must_use]
    pub fn alias(&self) -> String {
        self.node.config().alias.clone()
    }

    /// Phiên bản lược đồ đem so khi bắt tay (L5).
    #[frb(sync)]
    #[must_use]
    pub fn schema_version(&self) -> u32 {
        self.node.config().schema_version
    }

    /// Địa chỉ mạng nội bộ của máy này (không loopback, không địa chỉ công cộng - L1).
    #[frb(sync)]
    #[must_use]
    pub fn local_addresses(&self) -> Vec<String> {
        local_ips().into_iter().map(|ip| ip.to_string()).collect()
    }

    /// Thiết bị đã ghép đôi, mới đồng bộ gần nhất trước.
    #[must_use]
    pub fn devices(&self) -> Vec<PairedDeviceDto> {
        let mut v: Vec<_> = self.node.devices().into_iter().map(device_dto).collect();
        v.sort_by(|a, b| {
            b.last_sync_at
                .cmp(&a.last_sync_at)
                .then_with(|| a.alias.cmp(&b.alias))
        });
        v
    }

    /// Gỡ thiết bị (máy kia không đồng bộ được với máy này nữa cho tới khi ghép đôi lại).
    pub fn remove_device(&self, fingerprint: String) -> ApiResult<bool> {
        Ok(self.node.remove_device(&fingerprint)?)
    }

    /// Gỡ thiết bị không đồng bộ quá 180 ngày; trả số máy đã gỡ.
    pub fn prune_stale_devices(&self) -> ApiResult<u32> {
        Ok(u32::try_from(self.node.prune_stale_devices()?).unwrap_or(u32::MAX))
    }

    /// Mở cổng ghép đôi tạm (hệ điều hành chọn cổng).
    pub async fn pairing_host(&self) -> ApiResult<LinkPairingHost> {
        let host = self.node.pairing_host(0).await?;
        let port = host.port().await?;
        Ok(LinkPairingHost { host, port })
    }

    /// Ghép đôi bằng nội dung mã QR của máy kia.
    pub async fn join_qr(&self, uri: String, cancel: &LinkCancel) -> ApiResult<PairedDeviceDto> {
        let node = self.node.clone();
        Ok(device_dto(node.join_qr(uri, Some(cancel.0.clone())).await?))
    }

    /// Nối tới cổng ghép đôi `IP:cổng` của máy kia để so mã số.
    pub async fn join_sas(&self, addr: String, cancel: &LinkCancel) -> ApiResult<LinkSas> {
        let addr = parse_addr(&addr)?;
        let node = self.node.clone();
        let s = node.join_sas(addr, Some(cancel.0.clone())).await?;
        Ok(LinkSas(s))
    }

    /// Mở cổng đồng bộ (hệ điều hành chọn cổng). Tự đóng sau 10 phút không có kết nối (L4) - giao diện còn đóng khi
    /// rời màn bằng cách huỷ [`LinkListener::serve_one`] và bỏ đối tượng.
    pub async fn listen(&self) -> ApiResult<LinkListener> {
        let l = self.node.listen(0).await?;
        let port = l.port().await?;
        Ok(LinkListener {
            node: self.node.clone(),
            listener: l,
            port,
        })
    }

    /// Bắt đầu nghe lời rao của thiết bị cùng app trong mạng nội bộ.
    pub fn discovery(&self) -> ApiResult<LinkDiscovery> {
        Ok(LinkDiscovery(self.node.discovery()?))
    }

    /// Đồng bộ (bên gọi) với thiết bị đã ghép đôi `peer` ở `addr` (`IP:cổng` cổng đồng bộ).
    pub async fn sync_with(
        &self,
        peer: String,
        addr: String,
        cancel: &LinkCancel,
    ) -> ApiResult<SyncReportDto> {
        let addr = parse_addr(&addr)?;
        let node = self.node.clone();
        // Future của tsulink 0.13 ~20 KB (lint `large_futures`): đặt trên heap.
        let rep =
            Box::pin(node.sync_with(peer.clone(), addr, Vec::new(), None, Some(cancel.0.clone()))).await?;
        Ok(report(&self.node, peer, rep.rows))
    }
}

fn report(node: &Node, peer: String, rows: usize) -> SyncReportDto {
    let peer_alias = node
        .devices()
        .into_iter()
        .find(|d| d.fingerprint == peer)
        .map(|d| d.alias)
        .unwrap_or_default();
    SyncReportDto {
        peer,
        peer_alias,
        rows: u32::try_from(rows).unwrap_or(u32::MAX),
    }
}

/// Cổng ghép đôi đang mở (bên hiện mã QR / chờ so mã số).
#[frb(opaque)]
#[derive(Debug, Clone)]
pub struct LinkPairingHost {
    host: PairingHostHandle,
    port: u16,
}

impl LinkPairingHost {
    /// Cổng đang nghe.
    #[frb(sync)]
    #[must_use]
    pub fn port(&self) -> u16 {
        self.port
    }

    /// Địa chỉ `IP:cổng` để máy kia nhập khi so mã số.
    #[frb(sync)]
    #[must_use]
    pub fn addresses(&self) -> Vec<String> {
        local_ips()
            .into_iter()
            .map(|ip| SocketAddr::new(ip, self.port).to_string())
            .collect()
    }

    /// Nội dung mã QR mới (mã một lần, hạn 120 giây; mã cũ chưa quét bị thay).
    pub async fn qr_uri(&self) -> ApiResult<String> {
        Ok(self.host.qr_uri(Vec::new()).await?)
    }

    /// Chờ máy kia quét mã QR vừa tạo (tới khi mã hết hạn).
    pub async fn accept_qr(&self, cancel: &LinkCancel) -> ApiResult<PairedDeviceDto> {
        let host = self.host.clone();
        Ok(device_dto(host.accept_qr(Some(cancel.0.clone())).await?))
    }

    /// Chờ máy kia nối để so mã số, tối đa `wait_secs` giây. KHÔNG gọi khi [`Self::accept_qr`] còn chờ (huỷ trước).
    pub async fn accept_sas(&self, wait_secs: u32, cancel: &LinkCancel) -> ApiResult<LinkSas> {
        let host = self.host.clone();
        let s = host
            .accept_sas(
                u64::from(wait_secs.clamp(1, MAX_SAS_WAIT_SECS)),
                Some(cancel.0.clone()),
            )
            .await?;
        Ok(LinkSas(s))
    }
}

/// Phiên so mã số đang chờ người dùng xác nhận.
#[frb(opaque)]
#[derive(Debug, Clone)]
pub struct LinkSas(SasHandle);

impl LinkSas {
    /// Mã 6 chữ số hai người so.
    #[frb(sync)]
    #[must_use]
    pub fn code(&self) -> String {
        self.0.code().to_owned()
    }

    /// Tên máy kia.
    #[frb(sync)]
    #[must_use]
    pub fn peer_alias(&self) -> String {
        self.0.peer_alias().to_owned()
    }

    /// Vân tay máy kia.
    #[frb(sync)]
    #[must_use]
    pub fn peer_fingerprint(&self) -> String {
        self.0.peer_fingerprint().to_owned()
    }

    /// Người dùng bấm "Khớp" (`true`) hoặc "Không khớp" (`false`). Chỉ gọi được một lần.
    pub async fn finish(&self, confirmed: bool) -> ApiResult<PairedDeviceDto> {
        let s = self.0.clone();
        Ok(device_dto(s.finish(confirmed).await?))
    }
}

/// Cổng đồng bộ đang mở (bên nghe).
#[frb(opaque)]
#[derive(Debug, Clone)]
pub struct LinkListener {
    node: Arc<Node>,
    listener: SyncListener,
    port: u16,
}

impl LinkListener {
    /// Cổng đang nghe (đưa vào lời rao).
    #[frb(sync)]
    #[must_use]
    pub fn port(&self) -> u16 {
        self.port
    }

    /// Chờ một thiết bị đã ghép đôi nối tới rồi đồng bộ trọn một phiên. Hết 10 phút không ai nối ⇒ `link.idle`.
    pub async fn serve_one(&self, cancel: &LinkCancel) -> ApiResult<SyncReportDto> {
        let l = self.listener.clone();
        let served = Box::pin(l.serve_one(Vec::new(), None, Some(cancel.0.clone()))).await?;
        Ok(report(&self.node, served.peer, served.report.rows))
    }
}

/// Khám phá đang chạy.
#[frb(opaque)]
#[derive(Debug, Clone)]
pub struct LinkDiscovery(DiscoveryHandle);

impl LinkDiscovery {
    /// Rao máy này (cổng đồng bộ `port`); trả số giao diện mạng gửi được.
    pub async fn announce(&self, port: u16) -> ApiResult<u32> {
        let d = self.0.clone();
        Ok(u32::try_from(d.announce(port).await?).unwrap_or(u32::MAX))
    }

    /// Thiết bị kế tiếp nghe thấy, chờ tối đa `wait_ms`; `None` khi hết giờ.
    pub async fn next(&self, wait_ms: u32, cancel: &LinkCancel) -> ApiResult<Option<DiscoveredPeerDto>> {
        let d = self.0.clone();
        let p = d.next(u64::from(wait_ms), Some(cancel.0.clone())).await?;
        Ok(p.map(|p| DiscoveredPeerDto {
            fingerprint: p.fingerprint,
            alias: clean_alias(&p.alias),
            addr: p.addr.to_string(),
            paired: p.paired,
        }))
    }
}

/// Ma trận mã QR (để Dart tự vẽ - không thêm gói vẽ QR).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QrMatrix {
    /// Số ô mỗi cạnh.
    pub size: u32,
    /// `size * size` ô theo hàng; 1 = ô tối.
    pub modules: Vec<u8>,
}

/// Mã hoá `text` thành mã QR (mức sửa lỗi M).
#[frb(sync)]
pub fn qr_encode(text: String) -> ApiResult<QrMatrix> {
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M)
        .map_err(|_| ApiError::new("link.qr_too_long", "nội dung quá dài cho mã QR"))?;
    let size = u32::try_from(code.width()).unwrap_or(0);
    let modules = code
        .to_colors()
        .into_iter()
        .map(|c| u8::from(c == qrcode::Color::Dark))
        .collect();
    Ok(QrMatrix { size, modules })
}

/// Tìm mã ghép đôi TsuLink (`tsulink:...`) trong ảnh xám (kênh Y của khung camera). `row_stride` = số byte mỗi
/// hàng (>= `width`). Không thấy ⇒ `None`. Giải mã bằng Rust thuần (`rqrr`) - không SDK nhận dạng có mạng.
#[must_use]
pub fn qr_scan_luma(width: u32, height: u32, row_stride: u32, luma: Vec<u8>) -> Option<String> {
    quet_qr(width, height, row_stride, &luma, |s| s.starts_with("tsulink:"))
}

/// Giải mã QR trong ảnh xám, trả nội dung mã đầu tiên `chap_nhan` nhận (dùng chung cho ghép đôi và kích hoạt đơn vị).
pub(crate) fn quet_qr(
    width: u32,
    height: u32,
    row_stride: u32,
    luma: &[u8],
    chap_nhan: impl Fn(&str) -> bool,
) -> Option<String> {
    if width == 0 || height == 0 || width > MAX_SCAN_SIDE || height > MAX_SCAN_SIDE || row_stride < width {
        return None;
    }
    let (w, h, stride) = (width as usize, height as usize, row_stride as usize);
    let need = stride.checked_mul(h - 1)?.checked_add(w)?;
    if luma.len() < need {
        return None;
    }
    let mut img = rqrr::PreparedImage::prepare_from_greyscale(w, h, |x, y| {
        luma.get(y * stride + x).copied().unwrap_or(255)
    });
    img.detect_grids()
        .into_iter()
        .filter_map(|g| g.decode().ok().map(|(_, s)| s))
        .find(|s| chap_nhan(s))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn loi_tsulink_ra_ma_on_dinh_khong_lo_dia_chi() {
        let e: ApiError = LinkError::PublicAddress("8.8.8.8".into()).into();
        assert_eq!(e.code, "link.public_address");
        assert!(!e.detail.contains("8.8.8.8"));
        let e: ApiError = LinkError::SchemaMismatch { local: 4, remote: 5 }.into();
        assert_eq!(e.code, "link.schema_mismatch");
        let e: ApiError = LinkError::Tls("fp ABC".into()).into();
        assert!(!e.detail.contains("ABC"));
        assert_eq!(ApiError::from(LinkError::Cancelled).code, "link.cancelled");
        // Mã mới của tsulink 0.12 (23-25) có mã riêng, không rơi vào `link.other`.
        assert_eq!(ApiError::from(LinkError::Internal).code, "link.internal");
        assert_eq!(ApiError::from(LinkError::StorageKey).code, "link.storage_key");
        assert_eq!(
            ApiError::from(LinkError::StorageKeyRequired).code,
            "link.storage_key_required"
        );
    }

    #[test]
    fn khoa_kho_32_byte_ngau_nhien() {
        let (a, b) = (
            link_generate_storage_key().unwrap(),
            link_generate_storage_key().unwrap(),
        );
        assert_eq!(a.len(), 32);
        assert_ne!(a, b);
        assert!(StorageKey::from_bytes(&a[..31]).is_err());
    }

    #[test]
    fn dia_chi_sai_khuon_bi_tu_choi() {
        assert_eq!(parse_addr("abc").unwrap_err().code, "link.bad_address");
        assert_eq!(parse_addr(" 192.168.1.5:4000 ").unwrap().port(), 4000);
    }

    #[test]
    fn ten_may_bo_ky_tu_dieu_khien_va_cat_ngan() {
        assert_eq!(clean_alias("  \n"), "Tsu Tmy LINK");
        assert_eq!(clean_alias("Máy\u{0007} A"), "Máy A");
        assert_eq!(clean_alias(&"x".repeat(100)).chars().count(), MAX_ALIAS_CHARS);
    }

    /// Vẽ `text` thành ảnh xám 4 điểm/ô + viền 4 ô ⇒ (cạnh, ảnh). Dùng chung cho test quét QR ở `unit_sync`.
    pub(crate) fn ve_qr(text: &str) -> (u32, Vec<u8>) {
        let m = qr_encode(text.to_owned()).unwrap();
        let s = (m.size + 8) * 4;
        let mut img = vec![255u8; (s * s) as usize];
        for y in 0..s {
            for x in 0..s {
                let (cx, cy) = (x / 4, y / 4);
                if (4..4 + m.size).contains(&cx)
                    && (4..4 + m.size).contains(&cy)
                    && m.modules[((cy - 4) * m.size + (cx - 4)) as usize] == 1
                {
                    img[(y * s + x) as usize] = 0;
                }
            }
        }
        (s, img)
    }

    #[test]
    fn qr_ma_hoa_roi_quet_lai_duoc() {
        let uri = "tsulink:1?app=tmylink&fp=AB&a=192.168.1.5:4000&t=abc&exp=1";
        let m = qr_encode(uri.to_owned()).unwrap();
        assert_eq!(m.modules.len(), (m.size * m.size) as usize);
        // Vẽ ra ảnh xám 4 điểm/ô + viền 4 ô, hàng có đệm (stride > width) như khung camera.
        let (scale, quiet) = (4u32, 4u32);
        let side = (m.size + 2 * quiet) * scale;
        let stride = side + 16;
        let mut img = vec![255u8; (stride * side) as usize];
        for y in 0..side {
            for x in 0..side {
                let (cx, cy) = (x / scale, y / scale);
                if cx >= quiet && cy >= quiet && cx < quiet + m.size && cy < quiet + m.size {
                    let i = ((cy - quiet) * m.size + (cx - quiet)) as usize;
                    if m.modules[i] == 1 {
                        img[(y * stride + x) as usize] = 0;
                    }
                }
            }
        }
        assert_eq!(
            qr_scan_luma(side, side, stride, img.clone()).as_deref(),
            Some(uri)
        );
        // Bộ đệm thiếu / kích thước vô lý ⇒ None, không hoảng.
        assert_eq!(qr_scan_luma(side, side, stride, img[..10].to_vec()), None);
        assert_eq!(qr_scan_luma(0, 1, 1, vec![]), None);
        assert_eq!(qr_scan_luma(10, 10, 5, vec![0; 100]), None);
    }

    #[test]
    fn qr_khong_phai_tsulink_bi_bo_qua() {
        let m = qr_encode("https://example.com".to_owned()).unwrap();
        let side = m.size + 8;
        let mut img = vec![255u8; (side * side * 16) as usize];
        let s = side * 4;
        for y in 0..s {
            for x in 0..s {
                let (cx, cy) = (x / 4, y / 4);
                if (4..4 + m.size).contains(&cx) && (4..4 + m.size).contains(&cy) {
                    let i = ((cy - 4) * m.size + (cx - 4)) as usize;
                    if m.modules[i] == 1 {
                        img[(y * s + x) as usize] = 0;
                    }
                }
            }
        }
        assert_eq!(qr_scan_luma(s, s, s, img), None);
    }
}
