// Màn soạn nháp Danh bạ hệ thống (QT3): nhóm + mục, tìm không dấu, sửa trong hộp thoại, sắp thứ tự (kéo hoặc nút), xem trước,
// khôi phục mục đã xoá. Chỉ dựng DOM bằng API an toàn. Quyền và kiểm liên kết do máy chủ quyết; ẩn nút ở đây chỉ để gọn giao diện.
import { bieuTuong, TEN_BIEU_TUONG_NHOM } from './bieu-tuong';
import { baoLoi, baoXong, duO, el, nut, them, thongDiepLoi } from './dom';
import { goi } from './goi-api';

interface Nhom {
  id: string;
  ten: string;
  bieu_tuong: string;
  phien_ban: number;
  xoa_luc: string | null;
}

interface Muc {
  id: string;
  khoa: string;
  nhom: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string[];
  sso: boolean;
  an: boolean;
  phien_ban: number;
  xoa_luc: string | null;
}

interface Nhap {
  nhom: Nhom[];
  muc: Muc[];
  nguoi_sua: { ten: string; sua_luc: string }[];
}

type Loai = 'nhom' | 'muc';

// So với bản đang phục vụ (máy chủ tính, `/api/danh-ba/xem-truoc`); không đọc được ⇒ null, màn soạn nháp vẫn dùng được.
interface SoBan {
  them: ReadonlySet<string>;
  sua: ReadonlySet<string>;
}

async function docSoBan(): Promise<SoBan | null> {
  try {
    const kb = (await goi('GET', '/api/danh-ba/xem-truoc')).j['khac_biet'] as { them: string[]; sua: string[] };
    return { them: new Set(kb.them), sua: new Set(kb.sua) };
  } catch {
    return null;
  }
}

function nhanTrangThai(m: Muc, b: SoBan | null): HTMLElement | null {
  if (m.an) return el('em', {}, 'Ẩn');
  if (!b) return null;
  if (b.them.has(m.khoa)) return el('em', { class: 'moi' }, 'Mới, chưa phát hành');
  if (b.sua.has(m.khoa)) return el('em', { class: 'moi' }, 'Đã sửa, chưa phát hành');
  return el('em', { class: 'da-phat' }, 'Đã phát hành');
}

const khongDau = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();

function tenMien(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Hộp thoại có biểu mẫu: lỗi lưu hiện NGAY TRONG hộp và hộp không đóng, để không mất nội dung vừa gõ.
function hopBieuMau(tieuDe: string, truong: Node[], du: () => boolean, luu: () => Promise<void>): void {
  const loi = el('p', { role: 'alert', class: 'loi' });
  const hop = el('dialog', { 'aria-label': tieuDe });
  const nutLuu = el('button', { type: 'submit', class: 'chinh' }, 'Lưu nháp');
  const bieuMau = el(
    'form',
    { class: 'bieu-mau', novalidate: true },
    el('h2', {}, tieuDe),
    ...truong,
    loi,
    el('div', { class: 'hang' }, el('button', { type: 'button', onclick: () => { hop.close(); } }, 'Huỷ'), nutLuu),
  );
  bieuMau.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!du()) return;
    nutLuu.disabled = true;
    loi.textContent = '';
    luu()
      .then(() => {
        hop.close();
      })
      .catch((err: unknown) => {
        loi.textContent = thongDiepLoi(err);
      })
      .finally(() => {
        nutLuu.disabled = false;
      });
  });
  them(hop, bieuMau);
  hop.addEventListener('close', () => {
    hop.remove();
  });
  them(document.body, hop);
  hop.showModal();
}

function xemTruoc(d: Nhap): void {
  const hop = el('dialog', { 'aria-label': 'Xem trước danh bạ', class: 'xem-truoc' }, el('h2', {}, 'Xem trước (chưa phát hành)'));
  const veNhom = (ten: string, ds: Muc[]) => {
    if (ds.length === 0) return;
    them(
      hop,
      el('h3', {}, ten),
      el('ul', { class: 'the' }, ...ds.map((m) => el('li', {}, el('strong', {}, m.ten), m.mo_ta ? el('span', {}, m.mo_ta) : null, el('small', {}, tenMien(m.url))))),
    );
  };
  const hien = d.muc.filter((m) => !m.xoa_luc && !m.an);
  for (const g of d.nhom) if (!g.xoa_luc) veNhom(g.ten, hien.filter((m) => m.nhom === g.id));
  veNhom('Khác', hien.filter((m) => m.nhom === null));
  if (hien.length === 0) them(hop, el('p', {}, 'Nháp chưa có mục nào hiển thị.'));
  them(hop, el('button', { type: 'button', onclick: () => { hop.close(); } }, 'Đóng'));
  hop.addEventListener('close', () => {
    hop.remove();
  });
  them(document.body, hop);
  hop.showModal();
}

export async function phanDanhBa(duocSua: boolean): Promise<HTMLElement> {
  const doc = async (): Promise<[Nhap, SoBan | null]> => {
    const [r, b] = await Promise.all([goi('GET', '/api/danh-ba'), docSoBan()]);
    return [r.j as unknown as Nhap, b];
  };
  let [d, soBan] = await doc();
  const tim = el('input', { type: 'search', placeholder: 'Tìm theo tên, mô tả, địa chỉ, từ khoá', 'aria-label': 'Tìm trong danh bạ' });
  const noiDung = el('div', {});
  const nguoiSua = el('p', { class: 'phu' });

  const taiLai = async (): Promise<void> => {
    [d, soBan] = await doc();
    ve();
  };

  const lam = async (duong: string, than: Record<string, unknown>, xong: string): Promise<void> => {
    try {
      await goi('POST', `/api/danh-ba/${duong}`, than);
    } catch (e) {
      // Trượt thường vì dữ liệu đã cũ: tải lại để lần bấm sau dùng đúng phiên bản.
      await taiLai();
      throw e;
    }
    await taiLai();
    baoXong(xong);
  };

  const suaNhom = (g: Nhom | null): void => {
    const ten = el('input', { value: g?.ten ?? '', maxlength: '200' });
    const bt = el('input', { value: g?.bieu_tuong ?? '', maxlength: '100', placeholder: 'ví dụ: local_hospital', list: 'ds-bieu-tuong' });
    const goiY = el('datalist', { id: 'ds-bieu-tuong' }, ...TEN_BIEU_TUONG_NHOM.map((t) => el('option', { value: t })));
    hopBieuMau(g ? 'Sửa nhóm' : 'Thêm nhóm', [el('label', {}, 'Tên nhóm', ten), el('label', {}, 'Biểu tượng (tên Material, có thể để trống)', bt, goiY)], () => duO([ten, 'Nhập tên nhóm.']), async () => {
      const than = { ten: ten.value, bieu_tuong: bt.value.trim() };
      await goi('POST', g ? `/api/danh-ba/nhom/${g.id}` : '/api/danh-ba/nhom', g ? { ...than, phien_ban: g.phien_ban } : than);
      await taiLai();
      baoXong('Đã lưu nháp.');
    });
  };

  const suaMuc = (m: Muc | null, nhomMacDinh: string | null): void => {
    const ten = el('input', { value: m?.ten ?? '', maxlength: '200' });
    const url = el('input', { type: 'url', value: m?.url ?? '', maxlength: '2048', placeholder: 'https://' });
    const moTa = el('input', { value: m?.mo_ta ?? '', maxlength: '4000' });
    const tuKhoa = el('input', { value: m?.tu_khoa.join(', ') ?? '' });
    const nhom = el('select', {}, el('option', { value: '' }, 'Không nhóm'));
    const chon = m ? m.nhom : nhomMacDinh;
    for (const g of d.nhom) if (!g.xoa_luc) them(nhom, el('option', { value: g.id, ...(g.id === chon ? { selected: true } : {}) }, g.ten));
    const sso = el('input', { type: 'checkbox', ...(m?.sso ? { checked: true } : {}) });
    const an = el('input', { type: 'checkbox', ...(m?.an ? { checked: true } : {}) });
    hopBieuMau(
      m ? 'Sửa mục' : 'Thêm mục',
      [
        el('label', {}, 'Tên', ten),
        el('label', {}, 'Địa chỉ (https://)', url),
        el('label', {}, 'Mô tả', moTa),
        el('label', {}, 'Từ khoá tìm, cách nhau bằng dấu phẩy', tuKhoa),
        el('label', {}, 'Nhóm', nhom),
        el('label', { class: 'chon' }, sso, 'Đăng nhập qua SSO'),
        el('label', { class: 'chon' }, an, 'Ẩn (không đưa vào bản phát)'),
      ],
      () => duO([ten, 'Nhập tên.'], [url, 'Nhập địa chỉ.']),
      async () => {
        const than = {
          nhom: nhom.value || null,
          ten: ten.value,
          mo_ta: moTa.value,
          url: url.value.trim(),
          tu_khoa: tuKhoa.value.split(',').map((x) => x.trim()).filter((x) => x !== ''),
          sso: sso.checked,
          an: an.checked,
        };
        await goi('POST', m ? `/api/danh-ba/muc/${m.id}` : '/api/danh-ba/muc', m ? { ...than, phien_ban: m.phien_ban } : than);
        await taiLai();
        baoXong('Đã lưu nháp.');
      },
    );
  };

  const nutViTri = (loai: Loai, x: Nhom | Muc, i: number, tong: number): Node[] => {
    const tao = (nhan: string, moTa: string, den: number) => {
      const b = nut(nhan, () => lam(`${loai}/${x.id}/vi-tri`, { phien_ban: x.phien_ban, vi_tri: den }, 'Đã đổi thứ tự.'));
      b.setAttribute('aria-label', `${moTa}: ${x.ten}`);
      b.disabled = den < 0 || den >= tong;
      return b;
    };
    return [tao('↑', 'Chuyển lên', i - 1), tao('↓', 'Chuyển xuống', i + 1)];
  };

  // Kéo thả trong cùng một danh sách; bàn phím và màn cảm ứng dùng hai nút lên/xuống.
  const keoDuoc = (e: HTMLElement, loai: Loai, ds: (Nhom | Muc)[], i: number, dangKeo: { i: number }): void => {
    e.setAttribute('draggable', 'true');
    e.addEventListener('dragstart', (ev) => {
      ev.stopPropagation();
      dangKeo.i = i;
      ev.dataTransfer?.setData('text/plain', '');
    });
    e.addEventListener('dragend', () => {
      dangKeo.i = -1;
    });
    e.addEventListener('dragover', (ev) => {
      if (dangKeo.i >= 0) ev.preventDefault();
    });
    e.addEventListener('drop', (ev) => {
      const tu = ds[dangKeo.i];
      if (!tu || dangKeo.i === i) return;
      ev.preventDefault();
      ev.stopPropagation();
      dangKeo.i = -1;
      lam(`${loai}/${tu.id}/vi-tri`, { phien_ban: tu.phien_ban, vi_tri: i }, 'Đã đổi thứ tự.').catch(baoLoi);
    });
  };

  const veDanhSachMuc = (ds: Muc[], khop: (m: Muc) => boolean, sapDuoc: boolean): HTMLElement => {
    const dangKeo = { i: -1 };
    const ul = el('ul', { class: 'ds-muc' });
    ds.forEach((m, i) => {
      if (!khop(m)) return;
      const li = el(
        'li',
        {},
        el(
          'span',
          { class: 'ten' },
          el('span', { class: 'dong-ten' }, el('strong', {}, m.ten), nhanTrangThai(m, soBan), m.sso ? el('em', {}, 'SSO') : null),
          m.mo_ta ? el('span', { class: 'mo-ta' }, m.mo_ta) : null,
          el('small', { class: 'ma' }, tenMien(m.url)),
        ),
      );
      if (duocSua) {
        const viec = el('span', { class: 'viec' }, ...(sapDuoc ? nutViTri('muc', m, i, ds.length) : []));
        them(
          viec,
          nut('Sửa', () => {
            suaMuc(m, null);
            return Promise.resolve();
          }),
          nut(
            'Xoá',
            async () => {
              if (confirm(`Xoá "${m.ten}" khỏi nháp? Có thể khôi phục sau.`)) await lam(`muc/${m.id}/xoa`, { phien_ban: m.phien_ban }, 'Đã xoá khỏi nháp.');
            },
            true,
          ),
        );
        them(li, viec);
        if (sapDuoc) keoDuoc(li, 'muc', ds, i, dangKeo);
      }
      them(ul, li);
    });
    return ul;
  };

  const ve = (): void => {
    const tu = khongDau(tim.value.trim());
    const sapDuoc = duocSua && tu === '';
    const khop = (m: Muc) => tu === '' || khongDau([m.ten, m.mo_ta, m.url, ...m.tu_khoa].join(' ')).includes(tu);
    nguoiSua.textContent = d.nguoi_sua.length > 0 ? `Đã sửa nháp kể từ bản phát trước: ${d.nguoi_sua.map((x) => x.ten).join(', ')}.` : '';
    noiDung.replaceChildren();
    const nhomSong = d.nhom.filter((g) => !g.xoa_luc);
    const mucSong = d.muc.filter((m) => !m.xoa_luc);
    const dangKeo = { i: -1 };
    nhomSong.forEach((g, i) => {
      const ds = mucSong.filter((m) => m.nhom === g.id);
      if (tu !== '' && !ds.some(khop)) return;
      const dau = el('div', { class: 'dau-nhom' }, bieuTuong(g.bieu_tuong), el('h3', {}, g.ten));
      if (duocSua) {
        them(
          dau,
          ...(sapDuoc ? nutViTri('nhom', g, i, nhomSong.length) : []),
          nut('Thêm mục', () => {
            suaMuc(null, g.id);
            return Promise.resolve();
          }),
          nut('Sửa nhóm', () => {
            suaNhom(g);
            return Promise.resolve();
          }),
          nut('Xoá nhóm', () => lam(`nhom/${g.id}/xoa`, { phien_ban: g.phien_ban }, 'Đã xoá nhóm khỏi nháp.'), true),
        );
        if (sapDuoc) keoDuoc(dau, 'nhom', nhomSong, i, dangKeo);
      }
      them(noiDung, dau, veDanhSachMuc(ds, khop, sapDuoc));
    });
    const roi = mucSong.filter((m) => m.nhom === null);
    if (roi.some(khop)) them(noiDung, el('div', { class: 'dau-nhom' }, bieuTuong('folder'), el('h3', {}, 'Không nhóm')), veDanhSachMuc(roi, khop, sapDuoc));
    if (noiDung.childElementCount === 0) them(noiDung, el('p', {}, tu === '' ? 'Nháp chưa có nhóm hay mục nào.' : 'Không có mục nào khớp.'));
    const daXoa: [Loai, Nhom | Muc][] = [...d.nhom.filter((g) => g.xoa_luc).map((g): [Loai, Nhom] => ['nhom', g]), ...d.muc.filter((m) => m.xoa_luc).map((m): [Loai, Muc] => ['muc', m])];
    if (daXoa.length > 0) {
      them(
        noiDung,
        el(
          'details',
          {},
          el('summary', {}, `Đã xoá (${String(daXoa.length)})`),
          el(
            'ul',
            { class: 'ds-muc' },
            ...daXoa.map(([loai, x]) =>
              el(
                'li',
                {},
                el('span', { class: 'ten' }, `${loai === 'nhom' ? 'Nhóm' : 'Mục'}: ${x.ten}`),
                duocSua ? nut('Khôi phục', () => lam(`${loai}/${x.id}/khoi-phuc`, { phien_ban: x.phien_ban }, 'Đã khôi phục vào nháp.')) : null,
              ),
            ),
          ),
        ),
      );
    }
  };

  tim.addEventListener('input', ve);
  ve();
  const thanh = el('div', { class: 'hang' }, tim);
  if (duocSua) {
    them(
      thanh,
      nut('Thêm mục', () => {
        suaMuc(null, null);
        return Promise.resolve();
      }),
      nut('Thêm nhóm', () => {
        suaNhom(null);
        return Promise.resolve();
      }),
    );
  }
  them(
    thanh,
    nut('Xem trước', () => {
      xemTruoc(d);
      return Promise.resolve();
    }),
  );
  return el('section', { class: 'danh-ba' }, el('h2', {}, 'Danh bạ hệ thống (nháp)'), thanh, nguoiSua, noiDung);
}
