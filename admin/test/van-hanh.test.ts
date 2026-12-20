// QT5: nhật ký xuất ra kiểm lại được, sao lưu D1 nạp lại được (diễn tập khôi phục chạy tự động trên SQLite thật).
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { DongDaGhi } from '../worker/kiem-toan-bam';
import { csvNhatKy, jsonNhatKy, mocNgay, oCsv, type DongNhatKy } from '../web/xuat-nhat-ky';
import { kiemNhatKy } from '../scripts/kiem-nhat-ky.mjs';
import { kiemBanSao, mocTruoc } from '../scripts/sao-luu-d1.mjs';
import { BAM_GOC, taoSql } from '../scripts/tao-chu-dau-tien.mjs';
import { taoD1 } from './d1-gia';

function coDuLieu(): DatabaseSync {
  const { sqlite } = taoD1();
  let truoc = BAM_GOC;
  for (const [i, email] of ['a@example.com', 'b@example.com'].entries()) {
    sqlite.exec(taoSql({ email, ten: 'Chu He Thong', bay: Date.parse('2026-12-20T08:00:00Z') + i * 1000, bamTruoc: truoc, khanCap: false, hienCo: null, soChu: 0 }).sql);
    truoc = (sqlite.prepare('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1').get() as { bam: string }).bam;
  }
  return sqlite;
}

const dongCua = (s: DatabaseSync) => s.prepare('SELECT * FROM kiem_toan ORDER BY id').all() as unknown as DongDaGhi[];

// Bản xuất SQL cùng dạng `wrangler d1 export`: bảng, dữ liệu, rồi chỉ mục và trigger.
function xuatSql(s: DatabaseSync, boTrigger = false): string {
  const obj = s.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all() as { type: string; name: string; sql: string }[];
  const gt = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);
  const bang = obj.filter((o) => o.type === 'table');
  const chen = bang.flatMap((b) =>
    s.prepare(`SELECT * FROM "${b.name}"`).all().map((r) => {
      const cot = Object.keys(r).map((k) => `"${k}"`).join(',');
      return `INSERT INTO "${b.name}" (${cot}) VALUES (${(Object.values(r) as (string | number | null)[]).map(gt).join(',')});`;
    }),
  );
  const khac = obj.filter((o) => o.type !== 'table' && !(boTrigger && o.type === 'trigger'));
  return ['PRAGMA defer_foreign_keys=TRUE;', ...bang.map((o) => `${o.sql};`), ...chen, ...khac.map((o) => `${o.sql};`)].join('\n');
}

describe('xuất nhật ký', () => {
  it('JSON xuất ra giữ đủ cột để kiểm lại chuỗi; sửa một chữ hoặc mất mốc cũ đều lộ', async () => {
    const dong = dongCua(coDuLieu());
    expect(dong.length).toBeGreaterThan(1);
    // Giao diện nhận dòng mới trước; tệp xuất luôn xếp id tăng.
    const nguoc = Array.from(dong).reverse() as unknown as DongNhatKy[];
    const tep = JSON.parse(jsonNhatKy(nguoc, '2026-12-20T09:00:00.000Z')) as { loai: string; dong: DongDaGhi[] };
    expect(tep.loai).toBe('tsutmylink-nhat-ky');
    const dau = dong.at(-1)?.bam ?? '';
    expect(await kiemNhatKy(tep.dong)).toEqual({ ok: true, so_dong: dong.length, dau_chuoi: dau });
    expect(await kiemNhatKy(tep.dong, dong[0]?.bam)).toMatchObject({ ok: true });
    expect(await kiemNhatKy(tep.dong.map((d, i) => (i === 0 ? { ...d, hanh_dong: 'sua.len' } : d)))).toMatchObject({ ok: false });
    const cat = await kiemNhatKy(tep.dong.slice(0, -1), dau);
    expect(cat.ok ? '' : cat.vi_sao).toContain('mốc băm cũ');
    expect(await kiemNhatKy([])).toMatchObject({ ok: false });
  });

  it('CSV: chống công thức Excel, nháy kép, xuống dòng; có BOM và mã gốc', () => {
    for (const v of ['=1+1', '+1', '-1', '@A1', '  =1', '|x', '\uff1d1']) expect(oCsv(v), v).toBe(`"'${v}"`);
    // Dấu tách `;` của Excel vùng Việt Nam và xuống dòng không mở được ô công thức.
    expect(oCsv('x;=HYPERLINK(1)\n @A')).toBe('"x;\'=HYPERLINK(1)\n\' @A"');
    expect(oCsv('x;"=1+1&"')).toBe('"x;\'""=1+1&"""');
    expect(oCsv('a "b"\nc')).toBe('"a ""b""\nc"');
    const csv = csvNhatKy([{ id: 1, luc: 'x', ai: 'tk:AAAA', hanh_dong: 'danh_ba.phat_hanh', doi_tuong: 'ban:1', ly_do: '=HYPERLINK("x")', truoc: null, sau: null, bam_truoc: '', bam: '' }], {});
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv).toContain('"danh_ba.phat_hanh"');
  });

  it('mốc ngày theo giờ Việt Nam; sai khuôn ⇒ rỗng', () => {
    expect(mocNgay('2026-12-20')).toBe('2026-12-19T17:00:00.000Z');
    expect(mocNgay('2026-12-31', 1)).toBe('2026-12-31T17:00:00.000Z');
    expect(mocNgay('20/12/2026')).toBe('');
  });
});

describe('sao lưu D1 (diễn tập khôi phục)', () => {
  it('bản xuất nạp lại được: đủ bảng, đúng số dòng, cùng đầu chuỗi kiểm toán', async () => {
    const s = coDuLieu();
    const kq = await kiemBanSao(xuatSql(s));
    expect(kq.so_dong['tai_khoan']).toBe(2);
    expect(kq.so_dong['kiem_toan']).toBe(dongCua(s).length);
    expect(kq.dau_chuoi).toBe(dongCua(s).at(-1)?.bam);
    expect(kq.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('bản hỏng không được coi là đạt: thiếu bảng, mất trigger chỉ-thêm, nhật ký bị sửa', async () => {
    await expect(kiemBanSao('CREATE TABLE a (b);')).rejects.toThrow('thiếu bảng');
    await expect(kiemBanSao(xuatSql(coDuLieu(), true))).rejects.toThrow('trigger');
    await expect(kiemBanSao(xuatSql(coDuLieu()).replace(/SELECT RAISE\(ABORT, '[^']*'\)/g, 'SELECT 1'))).rejects.toThrow('không còn chặn');
    await expect(kiemBanSao(xuatSql(taoD1().sqlite))).rejects.toThrow('rỗng');
    await expect(kiemBanSao(`${xuatSql(coDuLieu())}\nATTACH DATABASE '/khong/co/x.db' AS x;`)).rejects.toThrow();
    // Cả chuỗi bị dựng lại cho "đúng" vẫn lộ khi so với băm đầu chuỗi của bản sao lưu trước.
    const s = coDuLieu();
    await expect(kiemBanSao(xuatSql(s), dongCua(s)[0]?.bam)).resolves.toBeTruthy();
    await expect(kiemBanSao(xuatSql(s), 'f'.repeat(64))).rejects.toThrow('không nối tiếp');
    const sql = xuatSql(coDuLieu());
    const sua = sql.replace(/(INSERT INTO "kiem_toan"[^\n]*?)2026-12-20T08:00:00/, '$12026-12-20T07:00:00');
    expect(sua).not.toBe(sql);
    await expect(kiemBanSao(sua)).rejects.toThrow('chuỗi kiểm toán hỏng');
  });

  it('mốc lấy từ bản ĐẠT mới nhất của đúng CSDL; bản hỏng không có .json nên không thành mốc', () => {
    const tam = mkdtempSync(join(tmpdir(), 'tmy-moc-'));
    try {
      expect(mocTruoc(tam, 'tsutmylink-quantri')).toBeNull();
      for (const [t, b] of [['tsutmylink-quantri-2026-12-01T00-00-00-000Z', 'cu'], ['tsutmylink-quantri-2026-12-08T00-00-00-000Z', 'moi'], ['tsutmylink-quantri-thu-2026-12-09T00-00-00-000Z', 'thu']] as const) {
        writeFileSync(join(tam, `${t}.json`), JSON.stringify({ dau_chuoi: b }));
      }
      writeFileSync(join(tam, 'tsutmylink-quantri-2026-12-10T00-00-00-000Z-HONG.sql.age'), '');
      expect(mocTruoc(tam, 'tsutmylink-quantri')).toBe('moi');
      expect(mocTruoc(tam, 'tsutmylink-quantri-thu')).toBe('thu');
    } finally {
      rmSync(tam, { recursive: true, force: true });
    }
  });
});
