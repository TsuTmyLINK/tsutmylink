import { describe, expect, it } from 'vitest';
import { docNgayLe, hienNgayLe } from '../web/ngay-le';

describe('ô nhập ngày lễ', () => {
  it('ngày lẻ và khoảng ngày (qua tháng), gộp trùng, xếp tăng dần; hiện lại thành khoảng', () => {
    const r = docNgayLe('2/9/2027\n\n 30/01/2027 - 02/02/2027 \n31/01/2027');
    expect(r).toEqual({ ngay: ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02', '2027-09-02'], sai: null });
    expect(hienNgayLe(r.ngay)).toBe('30/01/2027 - 02/02/2027\n02/09/2027');
    expect(docNgayLe(hienNgayLe(r.ngay))).toEqual(r);
    expect(docNgayLe('  \n')).toEqual({ ngay: [], sai: null });
  });

  it('dòng sai ⇒ chỉ ra đúng dòng, không nhận một phần', () => {
    for (const d of ['30/02/2027', '2027-09-02', '02/09', 'Tết', '05/02/2027 - 01/02/2027', '01/01/2027 -', '01/01/2027 - 01/01/2029', '1/1/2027 - 2/1/2027 - 3/1/2027'])
      expect(docNgayLe(`01/01/2027\n${d}`)).toEqual({ ngay: [], sai: d });
  });
});
