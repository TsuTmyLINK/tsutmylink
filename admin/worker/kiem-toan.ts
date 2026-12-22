// Ghi thay đổi trạng thái CÙNG dòng kiểm toán trong một lô D1 (giao dịch): không có thay đổi nào thiếu dấu vết (L7).
import { BAM_GOC, bamDong, type DongKiemToan } from './kiem-toan-bam';

const SO_LAN_THU = 4;

export async function ghiLo(db: D1Database, cauLenh: readonly D1PreparedStatement[], dong: DongKiemToan): Promise<void> {
  for (let lan = 1; ; lan++) {
    const cuoi = await db.prepare('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1').first<{ bam: string }>();
    const truoc = cuoi?.bam ?? BAM_GOC;
    const bam = await bamDong(truoc, dong);
    const ghi = db
      .prepare('INSERT INTO kiem_toan (luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau, bam_truoc, bam) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(dong.luc, dong.ai, dong.hanh_dong, dong.doi_tuong, dong.ly_do, dong.truoc, dong.sau, truoc, bam);
    try {
      await db.batch(cauLenh.concat([ghi]));
      return;
    } catch (e) {
      // Hai lô cùng nối vào một băm trước ⇒ ràng buộc UNIQUE(bam_truoc) loại một lô; đọc lại đuôi chuỗi rồi thử lại.
      // Trùng email tài khoản (hai lượt thêm/đổi email song song) không phải xung đột chuỗi: thử lại vô ích, ném ngay (api.ts trả 409).
      if (lan >= SO_LAN_THU || !/UNIQUE/i.test(String(e)) || /tai_khoan\.email|gan_don_vi/.test(String(e))) throw e;
    }
  }
}

// JSON gọn cho cột trước/sau; bên gọi chỉ đưa trường đã chọn (không bao giờ mã phiên/lời mời/khoá).
export function tomTat(o: Record<string, unknown> | null): string | null {
  return o === null ? null : JSON.stringify(o);
}
