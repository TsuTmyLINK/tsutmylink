import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NHAN_HANH_DONG, nhanHanhDong, nhanLyDo, nhanMa } from '../web/nhan-kiem-toan';

const ten = { 'tk:abc12345': 'Nguyễn Văn A', 'muc:m1': 'Một cửa' };

describe('nhãn nhật ký kiểm toán', () => {
  it('mã đã biết ra tiếng Việt; mã lạ (kể cả tên thuộc tính của Object) giữ nguyên và đánh dấu', () => {
    expect(nhanHanhDong('tai_khoan.tao_chu_dau_tien')).toEqual({ nhan: 'Tạo tài khoản Chủ hệ thống', la: false });
    for (const ma of ['ma.la', 'constructor', '']) expect(nhanHanhDong(ma)).toEqual({ nhan: ma, la: true });
  });

  it('người và đối tượng hiện tên thay mã máy; không có tên thì nói rõ loại', () => {
    expect(nhanMa('tk:abc12345', ten)).toBe('Nguyễn Văn A');
    expect(nhanMa('muc:m1', ten)).toBe('Một cửa');
    expect(nhanMa('lenh-mot-lan', ten)).toBe('Lệnh quản trị một lần');
    expect(nhanMa('tk:zzzzzzzzzz', ten)).toBe('Tài khoản zzzzzz…');
    expect(nhanMa('ban:7', ten)).toBe('Bản số 7');
    expect(nhanMa('email:a***@example.com', ten)).toBe('a***@example.com');
    expect(nhanLyDo('tai-khoan-khoa')).toBe('Tài khoản đang khoá');
    expect(nhanMa('constructor', ten)).toBe('constructor');
    expect(nhanLyDo('tu-bat')).toContain('hai người');
    expect(nhanLyDo('Lý do tự do')).toBe('Lý do tự do');
  });

  it('mọi mã hành động trong mã nguồn đều có nhãn', () => {
    const tep = ['worker', 'worker/danh-ba', 'ky', 'scripts'].flatMap((d) =>
      readdirSync(d)
        .filter((f) => /\.(ts|mjs)$/.test(f))
        .map((f) => `${d}/${f}`),
    );
    const ma = new Set(tep.flatMap((t) => readFileSync(t, 'utf8').match(/(?<=')(?:tai_khoan|danh_ba|de_nghi|he_thong|cua_khan_cap|tan_suat|truy_cap|don_vi)\.[a-z_.]+(?=')/g) ?? []));
    // Tên QUYỀN hoặc loại băm thao tác, không bao giờ ghi vào nhật ký.
    for (const quyen of ['tai_khoan.xem', 'danh_ba.xem', 'danh_ba.sua', 'de_nghi.xem', 'danh_ba.duyet', 'danh_ba.huy_yeu_cau', 'don_vi.xem', 'don_vi.sua', 'don_vi.lenh']) ma.delete(quyen);
    expect(ma.size).toBeGreaterThan(30);
    expect(Array.from(ma).filter((m) => !Object.hasOwn(NHAN_HANH_DONG, m))).toEqual([]);
  });
});
