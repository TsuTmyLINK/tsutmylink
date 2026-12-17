// Lệnh nhập một lần từ gói cấu hình: chạy SQL sinh ra trên SQLite thật với đúng các migration.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kiemChuoi, type DongDaGhi } from '../worker/kiem-toan-bam';
import { taoSqlNhap } from '../scripts/nhap-tu-goi.mjs';
import { BAM_GOC } from '../scripts/tao-chu-dau-tien.mjs';
import { taoD1 } from './d1-gia';

const goi = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'packs', 'an-giang-nui-cam.json'), 'utf8')) as {
  groups: { key: string }[];
  systems: { key: string; url: string }[];
};
const p = { bay: Date.parse('2026-12-17T08:00:00Z'), bamTruoc: BAM_GOC };

describe('nhap-tu-goi', () => {
  it('nhập gói thật: giữ khoá, không mang giám sát hay tên đơn vị, kiểm toán nối chuỗi', async () => {
    const { sqlite } = taoD1();
    const { sql } = taoSqlNhap(goi, p);
    expect(sql).not.toMatch(/monitor|Núi Cấm/);
    sqlite.exec(sql);
    expect(sqlite.prepare('SELECT khoa FROM dm_nhom ORDER BY thu_tu').all().map((r) => r['khoa'])).toEqual(goi.groups.map((g) => g.key));
    expect(sqlite.prepare('SELECT khoa FROM dm_muc').all().map((r) => r['khoa']).sort()).toEqual(goi.systems.map((s) => s.key).sort());
    expect(await kiemChuoi(sqlite.prepare('SELECT * FROM kiem_toan ORDER BY id').all() as unknown as DongDaGhi[])).toMatchObject({ ok: true });
  });

  it('bảng đã có dữ liệu ⇒ dừng ở rào chắn, không thêm gì', () => {
    const { sqlite } = taoD1();
    sqlite.exec("INSERT INTO dm_nhom (id, khoa, ten, bieu_tuong, thu_tu, sua_luc) VALUES ('a', 'a', 'a', '', 0, 'x')");
    expect(() => {
      sqlite.exec(taoSqlNhap(goi, p).sql);
    }).toThrow(/NOT NULL/);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM dm_muc').get()).toEqual({ c: 0 });
  });

  it('một liên kết trượt ⇒ từ chối cả gói, lỗi không in URL', () => {
    const xau = { groups: [], systems: [{ key: 'a', group: null, name: 'A', url: ['https://a.gov.vn/?access_', 'token=abc123def456'].join(''), description: '' }] };
    expect(() => taoSqlNhap(xau, p)).toThrow(/bi-mat/);
    expect(() => taoSqlNhap(xau, p)).not.toThrow(/abc123/);
  });
});
