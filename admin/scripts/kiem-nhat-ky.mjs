#!/usr/bin/env node
// Kiểm chuỗi băm của nhật ký kiểm toán đã xuất từ trang quản trị (nút "Xuất toàn bộ (JSON có chuỗi băm)"), ngoài máy chủ:
//   node scripts/kiem-nhat-ky.mjs nhat-ky-quan-tri-2026-12-20.json [--moc <băm>]
// Mã thoát: 0 toàn vẹn, 1 hỏng, 2 tệp không đọc được. Chuỗi băm không có khoá: người sửa được CSDL có thể tính lại cả chuỗi, nên so với mốc cũ:
// `--moc` là băm dòng cuối của bản xuất hoặc bản sao lưu trước đó, phải còn trong chuỗi.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { kiemChuoi } from '../worker/kiem-toan-bam.ts';

export async function kiemNhatKy(dong, moc = null) {
  if (dong.length === 0) return { ok: false, vi_sao: 'tệp không có dòng nào' };
  const kq = await kiemChuoi(dong);
  if (!kq.ok) return { ok: false, vi_sao: `chuỗi băm hỏng tại dòng ${kq.hong_tai}` };
  if (moc !== null && !dong.some((d) => d.bam === moc)) return { ok: false, vi_sao: 'mốc băm cũ không còn trong chuỗi: nhật ký đã bị dựng lại hoặc cắt bớt' };
  return { ok: true, so_dong: dong.length, dau_chuoi: dong.at(-1).bam };
}

async function main() {
  const [tep, co, moc] = process.argv.slice(2);
  if (!tep || (co !== undefined && (co !== '--moc' || !/^[0-9a-f]{64}$/.test(moc ?? '')))) throw new Error('cách dùng: kiem-nhat-ky.mjs <tệp.json> [--moc <băm 64 ký tự hex>]');
  const j = JSON.parse(readFileSync(tep, 'utf8'));
  if (j.loai !== 'tsutmylink-nhat-ky' || !Array.isArray(j.dong)) throw new Error('không phải tệp nhật ký của trang quản trị');
  const kq = await kiemNhatKy(j.dong, moc ?? null);
  console.log(kq.ok ? `ĐẠT: ${kq.so_dong} dòng, băm dòng cuối ${kq.dau_chuoi}` : `HỎNG: ${kq.vi_sao}`);
  process.exitCode = kq.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 2;
  });
}
