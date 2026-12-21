import { describe, expect, it } from 'vitest';
import { chuoi, coDauHieuMat, laNgay, laUuidV7 } from '../src/chuan-hoa';
import { QUYEN, duocLam, duocXemVanBan, type Nguoi } from '../src/quyen';

describe('chuẩn hoá', () => {
  it('chuỗi: NFC, cắt, bỏ ký tự điều khiển, trần theo điểm mã', () => {
    expect(chuoi('  Vie\u0302\u0323t\u0007 ', 10)).toBe('Việt');
    expect(chuoi('a\nb', 10)).toBe('a\nb');
    expect(chuoi('ệệệ', 3)).toBe('ệệệ');
    expect(chuoi('ệệệệ', 3)).toBeNull();
    expect(chuoi(5, 3)).toBeNull();
  });

  it('ngày có thật trên lịch', () => {
    expect(laNgay('2028-02-29')).toBe(true);
    expect(laNgay('2027-02-29')).toBe(false);
    expect(laNgay('2026-13-01')).toBe(false);
    expect(laNgay('26-12-01')).toBe(false);
  });

  it('UUIDv7', () => {
    expect(laUuidV7('01890a5d-ac96-774b-bcce-b302099a8057')).toBe(true);
    expect(laUuidV7('01890a5d-ac96-474b-bcce-b302099a8057')).toBe(false);
    expect(laUuidV7('01890A5D-AC96-774B-BCCE-B302099A8057')).toBe(false);
  });

  // Cùng luật với lõi Rust (tabular::looks_confidential): cụm có dấu, hoặc "mật" đứng riêng có viết hoa.
  it.each([
    ['Văn bản MẬT', true],
    ['Tài liệu Tối Mật', true],
    ['bí mật   nhà nước', true],
    ['Độ mật: thường', true],
    ['Mật', true],
    ['mật khẩu wifi', false],
    ['Mất điện, mặt đường', false],
    ['toi mat', false],
    ['', false],
  ])('dấu hiệu mật: %s ⇒ %s', (s, ky) => {
    expect(coDauHieuMat(s)).toBe(ky);
  });
});

describe('quyền đọc từ quyen.json', () => {
  const vb = { bo_phan_chu_tri: 'B', bo_phan_phoi_hop: ['C'], nguoi_chu_tri: 'u1', nguoi_phoi_hop: ['u2'], chia_se: ['u3'], lanh_dao_chi_dao: 'ld9' };
  const n = (vai_tro: Nguoi['vai_tro'], id: string, bo_phan: string | null = null, phu_trach: string[] = []): Nguoi => ({ id, vai_tro, bo_phan, phu_trach });

  it('nạp đúng tệp', () => {
    expect(QUYEN.v).toBe(1);
  });

  it('xem văn bản theo vai trò và điều kiện', () => {
    expect(duocXemVanBan(n('quan_tri', 'q'), vb)).toBe(false);
    expect(duocXemVanBan(n('van_thu', 'x'), vb)).toBe(true);
    expect(duocXemVanBan(n('lanh_dao', 'ct'), vb)).toBe(true);
    expect(duocXemVanBan(n('lanh_dao', 'p', null, ['A']), vb)).toBe(false);
    expect(duocXemVanBan(n('lanh_dao', 'p', null, ['C']), vb)).toBe(true);
    expect(duocXemVanBan(n('lanh_dao', 'ld9', null, ['A']), vb)).toBe(true);
    expect(duocXemVanBan(n('truong_bo_phan', 't', 'C'), vb)).toBe(true);
    expect(duocXemVanBan(n('truong_bo_phan', 't', 'A'), vb)).toBe(false);
    for (const u of ['u1', 'u2', 'u3']) expect(duocXemVanBan(n('cong_chuc', u, 'A'), vb)).toBe(true);
    expect(duocXemVanBan(n('cong_chuc', 'u4', 'B'), vb)).toBe(false);
  });

  it('mặc định từ chối: hành động lạ, vai trò không có dòng, prototype', () => {
    expect(duocLam('khong_co', n('lanh_dao', 'ct'), vb)).toBe(false);
    expect(duocLam('tao_van_ban', n('cong_chuc', 'u1'), null)).toBe(false);
    expect(duocLam('constructor', n('lanh_dao', 'ct'), vb)).toBe(false);
    expect(duocLam('hoan_thanh', n('cong_chuc', 'u2'), vb)).toBe(false);
    expect(duocLam('hoan_thanh', n('cong_chuc', 'u1'), vb)).toBe(true);
  });
});
