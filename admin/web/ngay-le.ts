// Ô nhập ngày lễ: mỗi dòng một ngày `dd/mm/yyyy` hoặc một khoảng `dd/mm/yyyy - dd/mm/yyyy` ⇔ danh sách `YYYY-MM-DD` của máy chủ.
const NGAY_MS = 24 * 3600 * 1000;
export const NGAY_LE_TOI_DA = 400;

function docNgay(s: string): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (m === null) return null;
  const d = Number(m[1]);
  const t = Number(m[2]);
  const n = Number(m[3]);
  const x = new Date(Date.UTC(n, t - 1, d));
  return n >= 2000 && n <= 2200 && x.getUTCMonth() === t - 1 && x.getUTCDate() === d ? x.getTime() : null;
}

// `sai`: dòng đầu tiên không đọc được (null = đọc được hết). Trùng thì gộp; danh sách xếp tăng dần.
export function docNgayLe(chu: string): { ngay: string[]; sai: string | null } {
  const ra = new Set<string>();
  for (const dong of chu.split('\n')) {
    if (dong.trim() === '') continue;
    const [a, b, ...thua] = dong.split('-');
    const tu = docNgay(a ?? '');
    const den = b === undefined ? tu : docNgay(b);
    if (tu === null || den === null || thua.length > 0 || den < tu || den - tu >= NGAY_LE_TOI_DA * NGAY_MS) return { ngay: [], sai: dong.trim() };
    for (let x = tu; x <= den; x += NGAY_MS) ra.add(new Date(x).toISOString().slice(0, 10));
  }
  return { ngay: Array.from(ra).sort(), sai: null };
}

const hien = (s: string): string => s.split('-').reverse().join('/');

// Ngày liền nhau gộp thành một khoảng (kỳ nghỉ Tết là một dòng).
export function hienNgayLe(ds: readonly string[]): string {
  const khoang: [string, string][] = [];
  for (const d of Array.from(ds).sort()) {
    const cuoi = khoang.at(-1);
    if (cuoi !== undefined && Date.parse(d) - Date.parse(cuoi[1]) === NGAY_MS) cuoi[1] = d;
    else khoang.push([d, d]);
  }
  return khoang.map(([a, b]) => (a === b ? hien(a) : `${hien(a)} - ${hien(b)}`)).join('\n');
}
