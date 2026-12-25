// Tab Nhật ký (QT5): xem, lọc, xuất. Chỉ ĐỌC; nhật ký chỉ-thêm, không có nút sửa hay xoá.
import { bang, baoXong, chu, el, ngay, nut } from './dom';
import { goi, LoiGoi } from './goi-api';
import { NHAN_HANH_DONG, nhanHanhDong, nhanLyDo, nhanMa, type TenTheoMa } from './nhan-kiem-toan';
import { csvNhatKy, jsonNhatKy, mocNgay, type DongNhatKy } from './xuat-nhat-ky';

interface Trang {
  dong: DongNhatKy[];
  ten: TenTheoMa;
  con: boolean;
}

// Trần số dòng một lần xuất (mỗi trang 100 dòng, trần đọc 300 yêu cầu/phút): nhật ký lớn hơn thì thu hẹp khoảng ngày.
const TRAN_TRANG = 200;

async function docTrang(loc: URLSearchParams, truoc: number | null): Promise<Trang> {
  const q = new URLSearchParams(loc);
  if (truoc !== null) q.set('truoc', String(truoc));
  return (await goi('GET', `/api/kiem-toan?${q.toString()}`)).j as unknown as Trang;
}

async function docHet(loc: URLSearchParams): Promise<Trang> {
  const kq: Trang = { dong: [], ten: {}, con: true };
  for (let i = 0; kq.con && i < TRAN_TRANG; i++) {
    const t = await docTrang(loc, kq.dong.at(-1)?.id ?? null);
    kq.dong = kq.dong.concat(t.dong);
    kq.ten = { ...kq.ten, ...t.ten };
    kq.con = t.con && t.dong.length > 0;
  }
  return kq;
}

function taiXuong(ten: string, loai: string, noiDung: string): void {
  const url = URL.createObjectURL(new Blob([noiDung], { type: loai }));
  const a = el('a', { href: url, download: ten });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}

const NHOM_LOC: readonly (readonly [string, string])[] = [
  ['truy_cap', 'Truy cập bị từ chối'],
  ['tai_khoan', 'Tài khoản (tất cả)'],
  ['danh_ba', 'Danh bạ (tất cả)'],
  ['danh_ba.ky', 'Máy chủ ký'],
  ['de_nghi', 'Đề nghị'],
  ['he_thong', 'Hệ thống'],
  ['cua_khan_cap', 'Cửa khẩn cấp'],
  ['tan_suat', 'Vượt giới hạn thao tác'],
];

function dongBang(t: Trang): (Node | string)[][] {
  return t.dong.map((d) => {
    const hd = nhanHanhDong(d.hanh_dong);
    const chiTiet = [d.truoc === null ? '' : `Trước: ${d.truoc}`, d.sau === null ? '' : `Sau: ${d.sau}`].filter((x) => x !== '');
    return [
      ngay(d.luc),
      nhanMa(d.ai, t.ten),
      hd.la ? el('span', { class: 'la', title: 'Mã hành động chưa có nhãn' }, hd.nhan) : hd.nhan,
      nhanMa(d.doi_tuong, t.ten),
      nhanLyDo(d.ly_do ?? ''),
      chiTiet.length === 0 ? '' : el('details', {}, el('summary', {}, 'Xem'), ...chiTiet.map((x) => el('p', { class: 'ma' }, x))),
    ];
  });
}

// `thayHet` = false (vai `quan_tri`): máy chủ ẩn dòng về đơn vị khác, nên KHÔNG cho xuất JSON - thiếu dòng thì chuỗi băm luôn báo hỏng oan.
export async function phanKiemToan(thayHet: boolean): Promise<HTMLElement> {
  const loai = el('select', { id: 'nk-loai' }, el('option', { value: '' }, 'Tất cả'), el('optgroup', { label: 'Theo nhóm' }, ...NHOM_LOC.map(([v, n]) => el('option', { value: v }, n))), el('optgroup', { label: 'Từng thao tác' }, ...Object.entries(NHAN_HANH_DONG).map(([v, n]) => el('option', { value: v }, n))));
  const ai = el('select', { id: 'nk-ai' }, el('option', { value: '' }, 'Tất cả'));
  const tu = el('input', { type: 'date', id: 'nk-tu' });
  const den = el('input', { type: 'date', id: 'nk-den' });
  const ketQua = el('div', { 'aria-live': 'polite' });

  const moc = (o: HTMLInputElement, them: number): string => {
    const m = mocNgay(o.value, them);
    // Trình duyệt trả rỗng khi ngày gõ dở; năm sai khuôn thì `mocNgay` trả rỗng. Cả hai phải báo, không âm thầm bỏ lọc.
    if (o.validity.badInput || (o.value !== '' && m === '')) throw new LoiGoi(400, 'tham-so');
    return m;
  };

  const loc = (): URLSearchParams => {
    const q = new URLSearchParams();
    for (const [k, v] of [['hanh_dong', loai.value], ['ai', ai.value], ['tu', moc(tu, 0)], ['den', moc(den, 1)]] as const) if (v !== '') q.set(k, v);
    return q;
  };

  // Người đã thấy trong các trang vừa tải (vai giám sát không đọc được danh sách tài khoản).
  const daThay = new Set<string>();
  const gomNguoi = (t: Trang): void => {
    for (const d of t.dong) {
      if (daThay.has(d.ai)) continue;
      daThay.add(d.ai);
      ai.appendChild(el('option', { value: d.ai }, nhanMa(d.ai, t.ten)));
    }
  };

  let luot = 0;
  const ve = async (): Promise<void> => {
    const nay = ++luot;
    const boLoc = loc();
    let t = await docTrang(boLoc, null);
    if (nay !== luot) return; // đã đổi bộ lọc trong lúc chờ
    const hien = (): void => {
      gomNguoi(t);
      ketQua.replaceChildren(
        el('p', {}, t.dong.length === 0 ? 'Không có dòng nào khớp bộ lọc.' : `Đang hiện ${String(t.dong.length)} dòng${t.con ? ', còn nữa' : ''}.`),
        ...(t.dong.length === 0 ? [] : [bang('Nhật ký kiểm toán', ['Lúc', 'Ai', 'Hành động', 'Đối tượng', 'Lý do', 'Chi tiết'], dongBang(t))]),
        ...(t.con
          ? [
              nut('Xem thêm', async () => {
                const them = await docTrang(boLoc, t.dong.at(-1)?.id ?? null);
                if (nay !== luot) return;
                t = { dong: t.dong.concat(them.dong), ten: { ...t.ten, ...them.ten }, con: them.con };
                hien();
              }),
            ]
          : []),
      );
    };
    hien();
  };

  const xuat = async (kieu: 'csv' | 'json'): Promise<void> => {
    // JSON luôn là TOÀN BỘ nhật ký: thiếu dòng thì không kiểm được chuỗi băm.
    const t = await docHet(kieu === 'json' ? new URLSearchParams() : loc());
    const luc = new Date().toISOString();
    const ten = `nhat-ky-quan-tri-${luc.slice(0, 10)}${t.con ? '-chua-du' : ''}.${kieu}`;
    if (t.con && kieu === 'json') {
      baoXong('Nhật ký quá dài để xuất trọn từ trình duyệt. Dùng bản sao lưu CSDL (sổ tay vận hành).');
      return;
    }
    taiXuong(ten, kieu === 'csv' ? 'text/csv;charset=utf-8' : 'application/json', kieu === 'csv' ? csvNhatKy(t.dong, t.ten) : jsonNhatKy(t.dong, luc));
    baoXong(`Đã xuất ${String(t.dong.length)} dòng${t.con ? ' gần nhất; còn dòng cũ hơn, hãy thu hẹp khoảng ngày' : ''}.`);
  };

  const o = (nhan: string, dk: Node): HTMLElement => el('label', {}, nhan, dk);
  const c = (await goi('GET', '/api/kiem-toan/kiem-chuoi')).j;
  const khoi = el(
    'section',
    {},
    el('h2', {}, 'Nhật ký kiểm toán'),
    el('p', {}, c['ok'] === true ? `Chuỗi băm toàn vẹn (${chu(c['so_dong'])} dòng).` : `CẢNH BÁO: chuỗi băm hỏng tại dòng ${chu(c['hong_tai'])}. Làm theo sổ tay sự cố.`),
    ...(thayHet ? [] : [el('p', {}, 'Bạn không thấy dòng về đơn vị khác. Cần bản đủ để kiểm chuỗi băm thì nhờ chủ hệ thống xuất.')]),
    el('div', { class: 'hang loc' }, o('Thao tác', loai), o('Người thực hiện', ai), o('Từ ngày', tu), o('Đến hết ngày', den), nut('Lọc', ve)),
    el('div', { class: 'hang' }, nut('Xuất CSV theo bộ lọc', () => xuat('csv')), ...(thayHet ? [nut('Xuất toàn bộ (JSON có chuỗi băm)', () => xuat('json'))] : [])),
    ketQua,
  );
  await ve();
  return khoi;
}
