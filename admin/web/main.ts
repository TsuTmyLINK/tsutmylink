// Khung SPA rỗng của QT1: chỉ kiểm /healthz. Giao diện đăng nhập, tài khoản, danh bạ: QT2-QT3.
// Không innerHTML, không tài nguyên ngoài (CSP script-src 'self').
const trangThai = document.getElementById('trang-thai');

async function kiem(): Promise<void> {
  if (!trangThai) return;
  try {
    const res = await fetch('/healthz', { headers: { accept: 'application/json' } });
    trangThai.textContent = res.ok ? 'Máy chủ hoạt động.' : 'Máy chủ gặp sự cố.';
  } catch {
    trangThai.textContent = 'Không kết nối được máy chủ.';
  }
}

void kiem();
