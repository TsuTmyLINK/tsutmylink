// Tab Phát hành (QT3 PR3b-ui, ADR-0019 mục 2.3-2.4): bản đang phục vụ, khác biệt + xem trước nháp, phát hành, khôi phục + duyệt, đóng băng.
// Máy chủ và Worker ký quyết mọi điều kiện; khoá nút ở đây chỉ để báo trước lý do. Mọi lượt ghi nhạy đi qua `/nhay/` kèm băm đúng nội dung đang hiện.
import { baoXong, el, nut, them, thongDiepLoi, thongDiepMa, type O } from './dom';
import { goi, goiNhay, hoiLyDoNhay } from './goi-api';

interface MucPhat {
  khoa: string;
  nhom: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string[];
  sso: boolean;
}

interface NoiDung {
  nhom: { khoa: string; ten: string }[];
  muc: MucPhat[];
}

interface KhacBiet {
  them: string[];
  sua: string[];
  xoa: string[];
  ten_xoa: Record<string, string>;
  doi_mien: { khoa: string; cu: string; moi: string }[];
}

interface LoiMuc {
  khoa: string;
  loi: string;
}

interface XemTruoc {
  bam: string;
  noi_dung: NoiDung;
  loi: LoiMuc[];
  qua_lon: boolean;
  muc_an: { khoa: string; ten: string; url: string }[];
  hien_hanh_so: number | null;
  khac_biet: KhacBiet;
  hai_nguoi: boolean;
  dong_bang: boolean;
  toi_da_sua: boolean;
  trung_ban_hong: number | null;
  con_nguoi_phat_duoc: boolean;
}

interface BanPhat {
  so: number;
  loai: string;
  trang_thai: string;
  so_goc: number | null;
  tu_duyet: number;
  hong: number;
  ly_do: string;
  phat_luc: string | null;
  phat_boi: string | null;
  duyet_boi: string | null;
}

interface ChoDuyet {
  id: string;
  so_goc: number;
  ly_do: string;
  tao_luc: string;
  phat_boi: string | null;
}

interface BanXem {
  so: number;
  trang_thai: string;
  hong: boolean;
  noi_dung: NoiDung;
  loi: LoiMuc[];
  hien_hanh_so: number | null;
  khac_biet: KhacBiet;
}

interface Ai {
  nguoiPhatHanh: boolean;
  // Vẽ lại tab với dữ liệu mới; `thongBao` hiện sau khi vẽ xong.
  taiLai: (thongBao: string) => Promise<void>;
  // Sau đóng băng mọi phiên bị thu hồi: về màn đăng nhập.
  daDongBang: () => void;
}

const luc = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN') : '');
const TRANG_THAI_BAN: Readonly<Record<string, string>> = { da_phat: 'Đã phát', dang_ky: 'Đang ký', huy: 'Không phát được' };

function ketQuaKy(j: O): string {
  if (j['cho_duyet'] === true) return 'Đã gửi yêu cầu khôi phục, chờ một người phát hành khác duyệt (hạn 24 giờ).';
  const so = typeof j['so'] === 'number' ? String(j['so']) : '?';
  return `Đã phát bản số ${so}.${typeof j['canh_bao'] === 'string' ? ` CẢNH BÁO: sổ chưa ghi trọn (${j['canh_bao']}), hãy xem lịch sử và nhật ký.` : ''}`;
}

function canhBao(...con: (Node | string)[]): HTMLElement {
  return el('p', { class: 'canh-bao' }, ...con);
}

// Lỗi bộ kiểm chưa có câu riêng trong bảng thông báo chung (chỉ gặp khi dữ liệu hỏng, không do người soạn gõ sai).
const LOI_NOI_DUNG: Readonly<Record<string, string>> = {
  'hinh-dang': 'Dữ liệu sai cấu trúc.',
  khoa: 'Khoá nội bộ sai hoặc trùng.',
  'thu-tu': 'Thứ tự không liên tục.',
  'du-lieu': 'Dữ liệu sai kiểu.',
};

function dsLoi(ds: LoiMuc[], nd: NoiDung): HTMLElement | null {
  if (ds.length === 0) return null;
  const ten = new Map([...nd.nhom, ...nd.muc].map((x) => [x.khoa, x.ten]));
  return el('div', { class: 'canh-bao' }, el('strong', {}, `Nội dung chưa đạt bộ kiểm (${String(ds.length)} lỗi):`), el('ul', {}, ...ds.map((x) => el('li', {}, `${x.khoa ? (ten.get(x.khoa) ?? x.khoa) : 'Toàn bộ nháp'}: ${(Object.hasOwn(LOI_NOI_DUNG, x.loi) ? LOI_NOI_DUNG[x.loi] : undefined) ?? thongDiepMa(x.loi)}`))));
}

function veKhacBiet(kb: KhacBiet, nd: NoiDung): HTMLElement {
  const theoKhoa = new Map(nd.muc.map((m) => [m.khoa, m]));
  const doiMien = new Map(kb.doi_mien.map((x) => [x.khoa, x]));
  const dong = (nhan: string, khoa: string) => {
    const m = theoKhoa.get(khoa);
    const d = doiMien.get(khoa);
    return el(
      'li',
      d ? { class: 'doi-mien' } : {},
      el('em', {}, nhan),
      el('span', { class: 'ten' }, el('strong', {}, m?.ten ?? (Object.hasOwn(kb.ten_xoa, khoa) ? kb.ten_xoa[khoa] : undefined) ?? khoa), m ? el('small', {}, m.url) : null),
      d ? el('span', { class: 'canh' }, `Đổi tên miền: ${d.cu} → ${d.moi}`) : null,
    );
  };
  const tong = kb.them.length + kb.sua.length + kb.xoa.length;
  return el(
    'div',
    {},
    el('p', {}, tong === 0 ? 'Không có mục nào thêm, sửa hay xoá (thay đổi về nhóm, nếu có, xem ở phần xem trước).' : `${String(kb.them.length)} thêm · ${String(kb.sua.length)} sửa · ${String(kb.xoa.length)} xoá · ${String(kb.doi_mien.length)} đổi tên miền`),
    el('ul', { class: 'khac-biet' }, ...kb.them.map((k) => dong('Thêm', k)), ...kb.sua.map((k) => dong('Sửa', k)), ...kb.xoa.map((k) => dong('Xoá', k))),
  );
}

// Toàn bộ nội dung sẽ tới app, kèm địa chỉ đầy đủ và từ khoá: người duyệt phải thấy hết những gì mình ký.
function veNoiDung(nd: NoiDung): HTMLElement {
  const hop = el('div', {});
  const ve = (ten: string, ds: MucPhat[]) => {
    if (ds.length === 0) return;
    them(
      hop,
      el('h4', {}, ten),
      el(
        'ul',
        { class: 'the' },
        ...ds.map((m) =>
          el('li', {}, el('strong', {}, m.sso ? `${m.ten} (SSO)` : m.ten), m.mo_ta ? el('span', {}, m.mo_ta) : null, el('small', {}, m.url), m.tu_khoa.length > 0 ? el('small', {}, `Từ khoá: ${m.tu_khoa.join(', ')}`) : null),
        ),
      ),
    );
  };
  for (const g of nd.nhom) ve(g.ten, nd.muc.filter((m) => m.nhom === g.khoa));
  ve('Khác', nd.muc.filter((m) => m.nhom === null));
  const nhom = new Set(nd.nhom.map((g) => g.khoa));
  ve('Nhóm không xác định', nd.muc.filter((m) => m.nhom !== null && !nhom.has(m.nhom)));
  const trong = nd.nhom.filter((g) => !nd.muc.some((m) => m.nhom === g.khoa));
  if (trong.length > 0) them(hop, el('p', { class: 'phu' }, `Nhóm không có mục: ${trong.map((g) => g.ten).join(', ')}.`));
  if (nd.muc.length === 0) them(hop, el('p', {}, 'Không có mục nào.'));
  return hop;
}

function veTrangThai(x: XemTruoc): HTMLElement {
  return el(
    'div',
    {},
    el('p', {}, x.hien_hanh_so === null ? 'Chưa có bản nào đang phục vụ.' : `Đang phục vụ: bản số ${String(x.hien_hanh_so)}.`, ` Chế độ hai người: ${x.hai_nguoi ? 'đang bật' : 'đang tắt'}.`),
    x.dong_bang ? canhBao('Hệ thống đang ĐÓNG BĂNG: không phát được nội dung mới. Khôi phục bản cũ vẫn làm được; gỡ ở mục Khẩn cấp cuối trang.') : '',
    x.trung_ban_hong !== null ? canhBao(`Nháp hiện tại trùng nội dung bản số ${String(x.trung_ban_hong)} đã đánh dấu hỏng. Sửa nháp trước khi phát.`) : '',
    !x.con_nguoi_phat_duoc ? canhBao('Không còn ai phát được nháp này: mọi người phát hành đều đã sửa nháp. Cần thêm một người phát hành, hoặc đề nghị tắt chế độ hai người (chờ 24 giờ).') : '',
  );
}

function lyDoKhoa(x: XemTruoc, ai: Ai): string {
  if (!ai.nguoiPhatHanh) return 'Chỉ người phát hành (chủ hoặc quản trị viên đang hoạt động) mới phát được.';
  if (x.dong_bang) return 'Đang đóng băng.';
  if (x.qua_lon) return 'Nháp vượt giới hạn kích thước của bản phát.';
  if (x.loi.length > 0) return 'Sửa các lỗi nội dung ở trên trước.';
  if (x.hai_nguoi && x.toi_da_sua) return 'Bạn đã sửa nháp kể từ bản phát trước, nên cần một người phát hành khác bấm phát hành.';
  return '';
}

function vePhatHanh(x: XemTruoc, ai: Ai): HTMLElement {
  const lua = (gt: string, nhan: string) => {
    const o = el('input', { type: 'radio', name: 'ban-truoc-hong', value: gt });
    return { o, nhan: el('label', { class: 'chon' }, o, nhan) };
  };
  const khong = lua('0', 'Không, bản đang phục vụ vẫn đúng');
  const co = lua('1', 'Có, bản đang phục vụ bị hỏng (đánh dấu hỏng, không bỏ dấu được; khôi phục về nó sau này luôn cần hai người)');
  const khoa = lyDoKhoa(x, ai);
  const b = nut('Phát hành', async () => {
    if (x.hien_hanh_so !== null && !khong.o.checked && !co.o.checked) {
      baoXong(`Hãy trả lời trước: bản số ${String(x.hien_hanh_so)} đang phục vụ có hỏng không?`);
      khong.o.focus();
      return;
    }
    const hong = co.o.checked;
    const ly = await hoiLyDoNhay(`Phát hành bản danh bạ mới${hong ? ` và đánh dấu bản số ${String(x.hien_hanh_so)} là hỏng` : ''}`);
    if (!ly) return;
    const hd = { loai: 'danh_ba.phat_hanh', doi_tuong: 'nhap', noi_dung: { bam: x.bam, ban_truoc_hong: hong ? '1' : '0', hien_hanh_so: String(x.hien_hanh_so ?? '') } };
    let tb: string;
    try {
      tb = ketQuaKy((await goiNhay('/api/danh-ba/phat-hanh', { ly_do: ly, bam: x.bam, ban_truoc_hong: hong, hien_hanh_so: x.hien_hanh_so }, hd)).j);
    } catch (e) {
      // Trượt thường vì nháp hoặc bản đang phục vụ đã đổi: vẽ lại để lần bấm sau duyệt đúng thứ đang có.
      tb = thongDiepLoi(e);
    }
    await ai.taiLai(tb);
  });
  b.classList.add('chinh');
  b.disabled = khoa !== '';
  return el(
    'div',
    { class: 'phat' },
    x.hien_hanh_so !== null && khoa === '' ? el('fieldset', {}, el('legend', {}, `Bản số ${String(x.hien_hanh_so)} đang phục vụ có hỏng không?`), khong.nhan, co.nhan) : '',
    b,
    khoa ? el('p', { class: 'phu' }, khoa) : '',
  );
}

// Hộp xem một bản cũ. Khôi phục và duyệt khôi phục chỉ bấm được từ đây, sau khi nội dung bản đó đã hiện ra.
async function moBan(so: number, ai: Ai, choDuyet: ChoDuyet | null): Promise<void> {
  const b = (await goi('GET', `/api/danh-ba/ban-phat/${String(so)}`)).j as unknown as BanXem;
  const hop = el('dialog', { 'aria-label': `Bản số ${String(so)}`, class: 'xem-ban' });
  const lam = async (viec: () => Promise<string | null>): Promise<void> => {
    let tb: string | null;
    try {
      tb = await viec();
    } catch (e) {
      tb = thongDiepLoi(e);
    }
    if (tb !== null) await ai.taiLai(tb);
  };
  const viec = el('div', { class: 'hang' });
  if (ai.nguoiPhatHanh && choDuyet) {
    them(
      viec,
      nut(`Duyệt và phát lại bản số ${String(so)}`, () => {
        hop.close();
        return lam(async () => {
          const ly = await hoiLyDoNhay(`Duyệt khôi phục về bản số ${String(so)}`);
          if (!ly) return null;
          const hd = { loai: 'danh_ba.duyet', doi_tuong: choDuyet.id, noi_dung: { so_goc: String(so) } };
          return ketQuaKy((await goiNhay(`/api/danh-ba/yeu-cau/${choDuyet.id}/duyet`, { ly_do: ly }, hd)).j);
        });
      }),
    );
  } else if (ai.nguoiPhatHanh && b.trang_thai === 'da_phat') {
    if (b.hien_hanh_so !== so)
      them(
        viec,
        nut(`Khôi phục về bản số ${String(so)}`, () => {
          hop.close();
          return lam(async () => {
            const ly = await hoiLyDoNhay(`Khôi phục về bản số ${String(so)} (phát lại nội dung này với số mới)`);
            if (!ly) return null;
            const hd = { loai: 'danh_ba.khoi_phuc', doi_tuong: `ban:${String(so)}`, noi_dung: {} };
            return ketQuaKy((await goiNhay('/api/danh-ba/khoi-phuc', { ly_do: ly, so_goc: so }, hd)).j);
          });
        }),
      );
    if (!b.hong)
      them(
        viec,
        nut(
          'Đánh dấu hỏng',
          () => {
            hop.close();
            return lam(async () => {
              const ly = await hoiLyDoNhay(`Đánh dấu bản số ${String(so)} là hỏng (không bỏ dấu được)`);
              if (!ly) return null;
              await goiNhay(`/api/danh-ba/ban-phat/${String(so)}/hong`, { ly_do: ly }, { loai: 'danh_ba.ban_hong', doi_tuong: `ban:${String(so)}`, noi_dung: {} });
              return `Đã đánh dấu bản số ${String(so)} là hỏng.`;
            });
          },
          true,
        ),
      );
  }
  them(viec, el('button', { type: 'button', onclick: () => { hop.close(); } }, 'Đóng'));
  them(
    hop,
    el('h2', {}, `Bản số ${String(so)}`),
    b.hong ? canhBao('Bản này đã bị đánh dấu hỏng.') : '',
    choDuyet ? el('p', {}, `Yêu cầu của ${choDuyet.phat_boi ?? 'tài khoản đã xoá'} lúc ${luc(choDuyet.tao_luc)}. Lý do: ${choDuyet.ly_do}`) : '',
    dsLoi(b.loi, b.noi_dung) ?? '',
    el('h3', {}, b.hien_hanh_so === null ? 'So với: chưa có bản nào đang phục vụ' : b.hien_hanh_so === so ? 'Bản này đang phục vụ' : `Thay đổi nếu phát lại, so với bản số ${String(b.hien_hanh_so)} đang phục vụ`),
    veKhacBiet(b.khac_biet, b.noi_dung),
    el('h3', {}, 'Toàn bộ nội dung bản này'),
    veNoiDung(b.noi_dung),
    viec,
  );
  hop.addEventListener('close', () => {
    hop.remove();
  });
  them(document.body, hop);
  hop.showModal();
}

function veChoDuyet(ds: ChoDuyet[], ai: Ai): HTMLElement | string {
  if (ds.length === 0) return '';
  return el(
    'section',
    {},
    el('h3', {}, 'Khôi phục đang chờ duyệt'),
    el(
      'ul',
      { class: 'ds-muc' },
      ...ds.map((y) =>
        el(
          'li',
          {},
          el('span', { class: 'ten' }, el('strong', {}, `Về bản số ${String(y.so_goc)}`), el('small', {}, `${y.phat_boi ?? 'tài khoản đã xoá'} · ${luc(y.tao_luc)} · ${y.ly_do}`)),
          el(
            'span',
            { class: 'viec' },
            nut('Xem nội dung', () => moBan(y.so_goc, ai, y)),
            ai.nguoiPhatHanh
              ? nut(
                  'Huỷ yêu cầu',
                  async () => {
                    const ly = await hoiLyDoNhay(`Huỷ yêu cầu khôi phục về bản số ${String(y.so_goc)}`);
                    if (!ly) return;
                    await goiNhay(`/api/danh-ba/yeu-cau/${y.id}/huy`, { ly_do: ly }, { loai: 'danh_ba.huy_yeu_cau', doi_tuong: y.id, noi_dung: { so_goc: String(y.so_goc) } });
                    await ai.taiLai('Đã huỷ yêu cầu khôi phục.');
                  },
                  true,
                )
              : null,
          ),
        ),
      ),
    ),
  );
}

function veLichSu(ds: BanPhat[], ai: Ai): HTMLElement {
  return el(
    'section',
    {},
    el('h3', {}, 'Lịch sử bản phát'),
    ds.length === 0
      ? el('p', {}, 'Chưa có bản nào.')
      : el(
          'ul',
          { class: 'ds-muc' },
          ...ds.map((b) =>
            el(
              'li',
              {},
              el(
                'span',
                { class: 'ten' },
                el('strong', {}, `Bản số ${String(b.so)}`),
                b.so_goc !== null ? el('em', {}, `Khôi phục từ ${String(b.so_goc)}`) : null,
                b.hong === 1 ? el('em', { class: 'hong' }, 'Hỏng') : null,
                el(
                  'small',
                  {},
                  [TRANG_THAI_BAN[b.trang_thai] ?? b.trang_thai, luc(b.phat_luc), b.phat_boi ?? '', b.tu_duyet === 1 ? 'tự duyệt' : b.duyet_boi ? `duyệt: ${b.duyet_boi}` : '', b.ly_do].filter((s) => s !== '').join(' · '),
                ),
              ),
              b.trang_thai === 'da_phat' ? nut('Xem', () => moBan(b.so, ai, null)) : null,
            ),
          ),
        ),
  );
}

function veKhanCap(x: XemTruoc, ai: Ai): HTMLElement | string {
  if (!ai.nguoiPhatHanh) return '';
  return el(
    'section',
    { class: 'khan-cap' },
    el('h3', {}, 'Khẩn cấp'),
    el(
      'p',
      {},
      x.dong_bang
        ? 'Đang đóng băng. Gỡ cần một người phát hành khác duyệt (không phải chờ 24 giờ): tạo đề nghị ở đây, người kia duyệt ở tab Tài khoản, rồi bạn bấm Thực hiện ở đó.'
        : 'Đóng băng chặn mọi lượt phát nội dung mới. Dùng khi nghi một tài khoản bị chiếm (kèm khoá tài khoản đó và thu hồi phiên Access của họ ở Cloudflare). Gỡ cần một người phát hành khác duyệt.',
    ),
    x.dong_bang
      ? nut('Đề nghị gỡ đóng băng', async () => {
          const ly = await hoiLyDoNhay('Đề nghị gỡ đóng băng');
          if (!ly) return;
          await goiNhay('/api/he-thong/dong-bang/go', { ly_do: ly }, { loai: 'he_thong.go_dong_bang', doi_tuong: 'co:dong_bang', noi_dung: {} });
          await ai.taiLai('Đã tạo đề nghị gỡ đóng băng, chờ người phát hành khác duyệt ở tab Tài khoản.');
        })
      : nut(
          'Đóng băng',
          async () => {
            const ly = await hoiLyDoNhay('Đóng băng danh bạ');
            if (!ly) return;
            await goiNhay('/api/danh-ba/dong-bang', { ly_do: ly }, { loai: 'danh_ba.dong_bang', doi_tuong: 'he-thong', noi_dung: {} });
            ai.daDongBang();
          },
          true,
        ),
  );
}

export async function phanPhatHanh(ai: Ai): Promise<HTMLElement> {
  const [a, b] = await Promise.all([goi('GET', '/api/danh-ba/xem-truoc'), goi('GET', '/api/danh-ba/ban-phat')]);
  const x = a.j as unknown as XemTruoc;
  return el(
    'section',
    { class: 'phat-hanh' },
    el('h2', {}, 'Phát hành danh bạ'),
    veTrangThai(x),
    el('h3', {}, x.hien_hanh_so === null ? 'Nháp (bản đầu tiên)' : `Thay đổi so với bản số ${String(x.hien_hanh_so)}`),
    dsLoi(x.loi, x.noi_dung) ?? '',
    veKhacBiet(x.khac_biet, x.noi_dung),
    el('details', {}, el('summary', {}, `Xem trước toàn bộ (${String(x.noi_dung.muc.length)} mục)`), veNoiDung(x.noi_dung)),
    x.muc_an.length > 0
      ? el(
          'details',
          { open: true },
          el('summary', {}, `Mục ẩn trong nháp, không vào bản phát (${String(x.muc_an.length)})`),
          el('ul', { class: 'ds-muc' }, ...x.muc_an.map((m) => el('li', {}, el('span', { class: 'ten' }, el('strong', {}, m.ten), el('small', {}, m.url))))),
        )
      : '',
    vePhatHanh(x, ai),
    veChoDuyet((b.j['cho_duyet'] ?? []) as ChoDuyet[], ai),
    veLichSu((b.j['ban_phat'] ?? []) as BanPhat[], ai),
    veKhanCap(x, ai),
  );
}
