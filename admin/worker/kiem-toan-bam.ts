// Băm chuỗi kiểm toán (ADR-0019 L7). Dùng chung cho Worker và lệnh một lần (`scripts/*.mjs` nạp tệp .ts này qua Node >= 23).
// KHÔNG đổi công thức: mọi dòng cũ sẽ trượt kiểm chuỗi. Chỉ dùng cú pháp TypeScript xoá được kiểu (không enum, không namespace).

export const BAM_GOC = '0'.repeat(64);

export interface DongKiemToan {
  luc: string;
  ai: string;
  hanh_dong: string;
  doi_tuong: string;
  ly_do: string | null;
  truoc: string | null;
  sau: string | null;
}

export async function bamDong(bamTruoc: string, d: DongKiemToan): Promise<string> {
  const chuan = JSON.stringify([bamTruoc, d.luc, d.ai, d.hanh_dong, d.doi_tuong, d.ly_do, d.truoc, d.sau]);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chuan)));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export interface DongDaGhi extends DongKiemToan {
  id: number;
  bam_truoc: string;
  bam: string;
}

// Kiểm chuỗi theo thứ tự id tăng. Trả id dòng đầu tiên hỏng, hoặc null nếu toàn chuỗi đúng.
export async function kiemChuoi(dong: readonly DongDaGhi[]): Promise<{ ok: boolean; hong_tai: number | null; so_dong: number }> {
  let truoc = BAM_GOC;
  for (const d of dong) {
    if (d.bam_truoc !== truoc || (await bamDong(truoc, d)) !== d.bam) return { ok: false, hong_tai: d.id, so_dong: dong.length };
    truoc = d.bam;
  }
  return { ok: true, hong_tai: null, so_dong: dong.length };
}
