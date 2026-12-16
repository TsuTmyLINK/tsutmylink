// Giới hạn tần suất (ADR-0019 mục 2.3). Đường nhạy đếm ở D1 (cửa sổ cố định); đường đọc/ghi thường dùng binding Rate Limiting.
import { sha256Hex } from './tien-ich';

export interface Tran {
  nhom: string;
  tran: number;
  cuaSoGiay: number;
}

export const TRAN_PASSKEY: Tran = { nhom: 'passkey', tran: 10, cuaSoGiay: 300 };
export const TRAN_LIEN_KET: Tran = { nhom: 'lien-ket', tran: 5, cuaSoGiay: 3600 };

// Tăng bộ đếm cho từng khoá (vd. email và IP). `vuot` nếu BẤT KỲ khoá nào vượt trần; `lanDau` khi đây là lượt đầu tiên vượt (chỉ lượt
// đó ghi kiểm toán, để kẻ dò không làm phình chuỗi kiểm toán). Khoá lưu dạng băm, không chứa email/IP rõ.
export async function vuotTran(db: D1Database, t: Tran, khoaRo: readonly string[], bayMs: number): Promise<{ vuot: boolean; lanDau: boolean }> {
  // Giây bắt đầu cửa sổ (đơn vị chung cho mọi nhóm ⇒ dọn được theo tuổi).
  const cuaSo = Math.floor(bayMs / 1000 / t.cuaSoGiay) * t.cuaSoGiay;
  let vuot = false;
  let lanDau = false;
  for (const k of khoaRo) {
    const khoa = await sha256Hex(`${t.nhom}\n${k}`);
    const r = await db
      .prepare('INSERT INTO dem_tan_suat (khoa, cua_so, dem) VALUES (?, ?, 1) ON CONFLICT (khoa, cua_so) DO UPDATE SET dem = dem + 1 RETURNING dem')
      .bind(khoa, cuaSo)
      .first<{ dem: number }>();
    if (!r || r.dem > t.tran) vuot = true;
    if (r?.dem === t.tran + 1) lanDau = true;
  }
  return { vuot, lanDau };
}

// Dọn cửa sổ cũ hơn một ngày (không ảnh hưởng đúng sai; gọi sau đăng nhập thành công).
export async function donTanSuat(db: D1Database, bayMs: number): Promise<void> {
  await db.prepare('DELETE FROM dem_tan_suat WHERE cua_so < ?').bind(Math.floor(bayMs / 1000) - 86400).run();
}
