// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { datDiaChi, diaChi, docDiaChi } from '../web/dia-chi';
import { bang, baoChua, baoO, el, hopThoai, truong } from '../web/dom';
import { phanDonVi } from '../web/don-vi';

beforeEach(() => {
  document.body.replaceChildren(el('main', { id: 'goc' }));
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('địa chỉ trang', () => {
  it('đọc đúng phần, bỏ phần sai khuôn và mọi thứ sau nó', () => {
    expect(docDiaChi('#/don-vi/01ABC/co-cau')).toEqual(['don-vi', '01ABC', 'co-cau']);
    expect(docDiaChi('')).toEqual([]);
    expect(docDiaChi('#/don-vi/..%2Ftai-khoan/x')).toEqual(['don-vi']);
    expect(docDiaChi('#/don-vi/a?b/x')).toEqual(['don-vi']);
  });

  it('mở chỗ mới thêm một bước lịch sử, trùng chỗ thì không', () => {
    const truoc = history.length;
    datDiaChi(['don-vi', 'd1']);
    datDiaChi(['don-vi', 'd1']);
    expect(diaChi()).toEqual(['don-vi', 'd1']);
    expect(history.length).toBe(truoc + 1);
  });

  it('không mở được đơn vị ⇒ nói rõ, giữ nguyên địa chỉ', async () => {
    datDiaChi(['don-vi', 'd1']);
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ loi: 'loi-may-chu' }, { status: 503 })));
    const g = await phanDonVi({ laChu: true, taiLai: () => Promise.resolve() });
    expect(g.textContent).toContain('Chưa mở được đơn vị này');
    expect(diaChi()).toEqual(['don-vi', 'd1']);
  });
});

describe('thành phần chung', () => {
  it('ô nhập nối nhãn; báo lỗi rồi sửa thì gợi ý vẫn gắn với ô', () => {
    const o = el('input');
    const t = truong('Tên', o, 'Gợi ý');
    document.body.appendChild(t);
    expect(t.querySelector('label')?.getAttribute('for')).toBe(o.id);
    const goiY = o.getAttribute('aria-describedby');
    baoO(o, 'Nhập tên.');
    baoO(o, 'Tên quá dài.');
    expect(t.querySelectorAll('.loi-o')).toHaveLength(1);
    expect(o.getAttribute('aria-describedby')).toContain(goiY ?? '?');
    o.dispatchEvent(new Event('input'));
    expect(t.querySelector('.loi-o')).toBeNull();
    expect(o.getAttribute('aria-describedby')).toBe(goiY);
  });

  it('bảng ghi tên cột vào từng ô cho màn hẹp', () => {
    const b = bang('Thử', ['Tên', ''], [['A', '']]);
    expect(Array.from(b.querySelectorAll('td')).map((x) => x.dataset['nhan'])).toEqual(['Tên', '']);
  });

  it('câu báo trong hộp nằm ở hàng nút dính đáy, không nằm dưới nó', () => {
    const h = hopThoai('Thử', '', el('div', { class: 'hang chan-hop' }, el('button', {}, 'Lưu')));
    if (!h.open) h.setAttribute('open', '');
    baoChua('Chưa lưu được.');
    baoChua('Vẫn chưa lưu được.');
    expect(h.querySelectorAll('.bao-hop')).toHaveLength(1);
    expect(h.querySelector('.chan-hop > .bao-hop:first-child')?.textContent).toBe('Vẫn chưa lưu được.');
  });

  it('đang nhập dở bấm Esc ⇒ hỏi lại; chưa nhập thì đóng luôn', () => {
    const hoi = vi.fn(() => false);
    vi.stubGlobal('confirm', hoi);
    const o = el('input');
    const h = hopThoai('Thử', '', o);
    const esc = () => h.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(esc()).toBe(true);
    o.dispatchEvent(new Event('input', { bubbles: true }));
    expect(esc()).toBe(false);
    expect(hoi).toHaveBeenCalledTimes(1);
  });
});
