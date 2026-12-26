// Địa chỉ trang ghi chỗ đang mở (CN3): `#/don-vi/<mã>/<phần>`. Dùng phần sau dấu # vì nó không gửi lên máy chủ (mã đơn vị không vào nhật ký web).
const PHAN = /^[0-9A-Za-z_-]{1,64}$/;

// Phần nào sai khuôn thì bỏ từ đó về sau: địa chỉ là dữ liệu người khác có thể gửi tới, mã sẽ đi vào đường dẫn API.
export function docDiaChi(bam: string): string[] {
  const ra: string[] = [];
  for (const p of bam.replace(/^#\/?/, '').split('/')) {
    if (!PHAN.test(p)) break;
    ra.push(p);
  }
  return ra;
}

export const diaChi = (): string[] => docDiaChi(location.hash);

// Đổi địa chỉ mà không tải lại. Mở chỗ khác ⇒ thêm bước lịch sử (nút Quay lại dùng được); trùng chỗ đang mở ⇒ thôi.
export function datDiaChi(phan: string[], thayThe = false): void {
  const moi = `#/${phan.join('/')}`;
  if (location.hash === moi) return;
  if (thayThe) history.replaceState(null, '', moi);
  else history.pushState(null, '', moi);
}
