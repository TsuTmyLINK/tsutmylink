// @vitest-environment happy-dom
// CN1 (BG-0028): thao tác nhạy trên trang quản trị không được mất nội dung đã nhập, không im lặng, không tự gửi lại.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phanDonVi } from '../web/don-vi';
import { baoLoi, duO, el, hoiLyDo, nut } from '../web/dom';
import { datNguoiDangXem, goi, goiNhay, goiNhayTep, hoiLyDoNhay, LoiGoi } from '../web/goi-api';

type Dap = { status?: number; j?: unknown; chuyen?: boolean; mat?: boolean };
let goiDi: { duong: string; phuongThuc: string; than: string }[] = [];
let dap: (duong: string, phuongThuc: string) => Dap = () => ({});

const TOI = 'tk-1';
const HD = { loai: 'x', doi_tuong: 'y', noi_dung: {} };
const cho = () => new Promise((r) => setTimeout(r, 5));
// Chờ theo điều kiện, không theo giờ: máy chậm không làm test đỏ.
const hien = (chuoi: string) => vi.waitFor(() => { expect(hop()?.textContent).toContain(chuoi); }, { timeout: 5000 });
const hop = () => Array.from(document.querySelectorAll<HTMLDialogElement>('dialog')).at(-1);
const nutTen = (ten: string, noi: ParentNode = document) => {
  const b = Array.from(noi.querySelectorAll<HTMLButtonElement>('button')).filter((x) => x.textContent === ten).at(-1);
  if (!b) throw new Error(`không thấy nút "${ten}"`);
  return b;
};
const gui = (d: HTMLDialogElement | undefined) => d?.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
const daGui = () => goiDi.filter((x) => x.phuongThuc === 'POST');

beforeEach(() => {
  document.body.replaceChildren(el('p', { id: 'thong-bao' }), el('main', { id: 'goc' }));
  goiDi = [];
  datNguoiDangXem(TOI);
  vi.stubGlobal('fetch', (duong: string, o: RequestInit) => {
    const pt = o.method ?? 'GET';
    goiDi.push({ duong, phuongThuc: pt, than: typeof o.body === 'string' ? o.body : '' });
    const d = dap(duong, pt);
    if (d.mat) return Promise.reject(new TypeError('mạng'));
    return Promise.resolve({ type: d.chuyen ? 'opaqueredirect' : 'basic', status: d.chuyen ? 0 : (d.status ?? 200), json: () => Promise.resolve(d.j ?? {}) });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const conHan = { j: { ok: true, tai_khoan: TOI } };

describe('hộp lý do', () => {
  it('lý do ngắn ⇒ báo tại ô, hộp còn mở; sửa thì hết báo; đủ thì trả lý do', async () => {
    const p = hoiLyDo('Việc');
    const o = hop()?.querySelector('textarea');
    if (!o) throw new Error('thiếu ô');
    o.value = ' ab ';
    gui(hop());
    expect(hop()?.open).toBe(true);
    expect(o.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(o.getAttribute('aria-describedby')?.split(' ')[0] ?? '')?.textContent).toContain('ít nhất 3 ký tự');
    o.value = 'lý do đủ';
    o.dispatchEvent(new Event('input'));
    expect(o.hasAttribute('aria-invalid')).toBe(false);
    gui(hop());
    expect(await p).toBe('lý do đủ');
    expect(hop()).toBeUndefined();
  });

  it('huỷ ⇒ null và nói rõ chưa thay đổi gì', async () => {
    dap = () => conHan;
    const p = hoiLyDoNhay('Việc');
    await hien('Lý do');
    nutTen('Huỷ').click();
    expect(await p).toBeNull();
    expect(document.getElementById('thong-bao')?.textContent).toBe('Đã huỷ, chưa thay đổi gì.');
  });
});

describe('đăng nhập lại', () => {
  it('trước khi hỏi lý do: trang đứng nguyên, xong thì hỏi lý do, chưa gửi gì', async () => {
    let het = true;
    dap = () => (het ? { chuyen: true } : conHan);
    const p = hoiLyDoNhay('Việc');
    await hien('Cần đăng nhập lại');
    const a = hop()?.querySelector('a');
    expect(a?.getAttribute('href')).toBe('/nhay/xac-nhan?ve=%2Fda-dang-nhap');
    expect(a?.getAttribute('target')).toBe('_blank');
    nutTen('Tôi đã đăng nhập xong').click();
    await hien('Chưa thấy lần đăng nhập mới');
    het = false;
    window.dispatchEvent(new Event('focus'));
    await hien('Lý do');
    const o = hop()?.querySelector('textarea');
    expect(o).toBeTruthy();
    expect(daGui()).toHaveLength(0);
    if (o) o.value = 'đủ dài';
    gui(hop());
    expect(await p).toBe('đủ dài');
  });

  it('hết hạn đúng lúc gửi: KHÔNG tự gửi lại, chỉ gửi khi bấm; thân gửi giống hệt', async () => {
    let het = true;
    dap = (_d, pt) => (het ? { status: 403, j: { loi: 'can-xac-thuc-lai' } } : pt === 'POST' ? { status: 201, j: { id: 'a' } } : conHan);
    const p = goiNhay('/api/x', { a: 1 }, HD);
    await hien('Cần đăng nhập lại');
    expect(daGui()).toHaveLength(1);
    het = false;
    window.dispatchEvent(new Event('focus'));
    await hien('CHƯA được gửi');
    expect(daGui()).toHaveLength(1);
    nutTen('Gửi thao tác').click();
    expect((await p).status).toBe(201);
    expect(daGui()).toHaveLength(2);
    expect(daGui()[1]?.than).toBe(daGui()[0]?.than);
  });

  it('gửi tệp gặp hết hạn cũng hỏi rồi mới gửi', async () => {
    let het = true;
    dap = (_d, pt) => (het ? { chuyen: true } : pt === 'POST' ? { j: { da_chuyen: true } } : conHan);
    const p = goiNhayTep('/api/x', new Blob(['a']), { chuyen: true }, HD);
    await hien('Cần đăng nhập lại');
    het = false;
    window.dispatchEvent(new Event('focus'));
    await hien('CHƯA được gửi');
    nutTen('Gửi thao tác').click();
    expect((await p).j['da_chuyen']).toBe(true);
  });

  it('đăng nhập bằng người khác ⇒ báo, không đi tiếp; huỷ ⇒ lỗi chua-dang-nhap-lai', async () => {
    let het = true;
    dap = () => (het ? { chuyen: true } : { j: { ok: true, tai_khoan: 'tk-khac' } });
    const p = hoiLyDoNhay('Việc').catch((e: unknown) => e);
    await hien('Cần đăng nhập lại');
    het = false;
    window.dispatchEvent(new Event('focus'));
    await hien('tài khoản khác');
    nutTen('Huỷ').click();
    expect(((await p) as LoiGoi).ma).toBe('chua-dang-nhap-lai');
    await expect(hoiLyDoNhay('Việc')).rejects.toMatchObject({ ma: 'nguoi-khac' });
    expect(daGui()).toHaveLength(0);
  });

  it('phiên thường hết hạn: các lượt đọc chung một hộp, xong thì tự đọc lại', async () => {
    let het = true;
    dap = (d) => (het ? { chuyen: true } : d === '/api/toi' ? { j: { tai_khoan: { id: TOI } } } : { j: { d } });
    const p = Promise.all([goi('GET', '/api/a'), goi('GET', '/api/b')]);
    await hien('Cần đăng nhập lại');
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    het = false;
    window.dispatchEvent(new Event('focus'));
    expect((await p).map((x) => x.j['d'])).toEqual(['/api/a', '/api/b']);
  });

  it('mất mạng khi gửi ⇒ nói chưa rõ kết quả; khi đọc ⇒ báo không kết nối được', async () => {
    dap = () => ({ mat: true });
    await expect(goi('POST', '/api/a')).rejects.toMatchObject({ ma: 'mat-mang' });
    await expect(goi('GET', '/api/a')).rejects.toMatchObject({ ma: 'khong-ket-noi' });
  });
});

describe('thông báo đúng chỗ, chống bấm đôi', () => {
  it('có hộp thoại đang mở ⇒ lỗi hiện trong hộp; ô trống báo từng ô', () => {
    const o = el('input');
    const o2 = el('input');
    const d = el('dialog', {}, o, o2);
    document.body.appendChild(d);
    d.showModal();
    baoLoi(new LoiGoi(409, 'xung-dot'));
    expect(d.textContent).toContain('Dữ liệu vừa thay đổi');
    expect(document.getElementById('thong-bao')?.textContent).toBe('');
    expect(duO([o, 'Thiếu A'], [o2, 'Thiếu B'])).toBe(false);
    expect(d.textContent).toContain('Thiếu A');
    expect(d.textContent).toContain('Thiếu B');
  });

  it('bấm đôi chỉ chạy một lần, nút khoá tới khi xong', async () => {
    let n = 0;
    const b = nut('X', async () => {
      n++;
      await cho();
    });
    document.body.appendChild(b);
    b.click();
    b.click();
    expect(n).toBe(1);
    expect(b.getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => { expect(b.disabled).toBe(false); });
  });
});

describe('tạo đơn vị', () => {
  const dung = async () => {
    const taiLai = vi.fn(() => Promise.resolve());
    const goc = document.getElementById('goc');
    goc?.replaceChildren(await phanDonVi({ laChu: true, taiLai }));
    const o = (ten: string) => {
      const n = Array.from(document.querySelectorAll('label')).find((l) => l.textContent === ten);
      const x = document.getElementById(n?.getAttribute('for') ?? '') as HTMLInputElement | null;
      if (!x) throw new Error(ten);
      return x;
    };
    nutTen('Tạo đơn vị').click();
    await hien('Người quản trị của đơn vị');
    return { taiLai, o };
  };

  it('ô bắt buộc trống ⇒ báo tại ô, không gọi máy chủ', async () => {
    dap = () => ({ j: { don_vi: [] } });
    const { o } = await dung();
    await vi.waitFor(() => { expect(nutTen('Tạo đơn vị').disabled).toBe(false); });
    goiDi = [];
    nutTen('Tạo đơn vị').click();
    await cho();
    expect(o('Tên đơn vị').getAttribute('aria-invalid')).toBe('true');
    expect(o('Họ tên').getAttribute('aria-invalid')).toBe('true');
    expect(goiDi).toHaveLength(0);
  });

  it('phiên nhạy hết hạn ⇒ đăng nhập lại, biểu mẫu còn nguyên, tạo được và báo tên đơn vị', async () => {
    let het = true;
    dap = (d, pt) => (d === '/api/don-vi' ? { j: { don_vi: [] } } : het ? { chuyen: true } : pt === 'POST' ? { status: 201, j: { id: 'dv-1', kiem_toan: true } } : conHan);
    const { o, taiLai } = await dung();
    o('Tên đơn vị').value = 'Đơn vị thử';
    o('Họ tên').value = 'Người Thử';
    nutTen('Tạo đơn vị').click();
    await hien('Cần đăng nhập lại');
    het = false;
    window.dispatchEvent(new Event('focus'));
    await hien('Lý do');
    expect(o('Tên đơn vị').value).toBe('Đơn vị thử');
    const ly = hop()?.querySelector('textarea');
    if (ly) ly.value = 'nghiệm thu';
    gui(hop());
    await vi.waitFor(() => { expect(taiLai).toHaveBeenCalled(); }, { timeout: 5000 });
    expect(daGui()).toHaveLength(1);
    expect(JSON.parse(daGui()[0]?.than ?? '{}')).toMatchObject({ ten: 'Đơn vị thử', ly_do: 'nghiệm thu' });
    expect(taiLai).toHaveBeenCalledWith(expect.stringContaining('Đã tạo đơn vị Đơn vị thử'));
    expect(location.hash).toBe('#/don-vi/dv-1');
    expect(document.querySelectorAll('dialog')).toHaveLength(0);
  });
});
