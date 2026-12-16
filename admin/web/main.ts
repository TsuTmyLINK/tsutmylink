// Trang quản trị (QT2): kích hoạt bằng liên kết một lần, đăng nhập passkey, tài khoản của tôi, quản lý tài khoản, đề nghị, nhật ký.
// Chỉ dựng DOM bằng API an toàn (textContent, không innerHTML); không tài nguyên ngoài (CSP script-src 'self').
// Máy chủ là nơi quyết quyền (L4): ẩn nút ở đây chỉ để gọn giao diện, không phải lớp bảo vệ.
import { dangNhap, datCsrf, goi, kichHoat, LoiGoi, themPasskey, xacThucHanhDong } from './goi-api';

type O = Record<string, unknown>;

const goc = document.getElementById('goc') as HTMLElement;

const THONG_BAO: Readonly<Record<string, string>> = {
  'chua-dang-nhap': 'Phiên đã hết, hãy đăng nhập lại.',
  'khong-du-quyen': 'Bạn không có quyền làm việc này.',
  'qua-nhieu-lan': 'Thử quá nhiều lần, hãy đợi vài phút.',
  'xac-thuc-that-bai': 'Xác minh passkey không thành công.',
  'lien-ket-khong-hop-le': 'Liên kết không hợp lệ, đã dùng, hết hạn, hoặc không dành cho email đang đăng nhập Access.',
  'ly-do': 'Cần ghi lý do (3-500 ký tự).',
  'email-da-co': 'Email này đã có tài khoản.',
  'passkey-cuoi': 'Không thu hồi được passkey cuối cùng của bạn.',
  'chua-du-24-gio': 'Đề nghị chỉ thực hiện được sau 24 giờ kể từ lúc tạo.',
  'de-nghi-het-han': 'Đề nghị đã quá 7 ngày, hãy tạo lại.',
  'nguoi-duyet-het-hieu-luc': 'Người duyệt không còn quyền phát hành, hãy tạo lại đề nghị.',
  'chua-du-hai-nguoi': 'Cần ít nhất hai người phát hành (mỗi người ≥ 2 passkey) mới bật được, và bạn phải là một trong số đó.',
  'de-nghi-da-co': 'Bạn đã có một đề nghị giống hệt đang chờ.',
  'xung-dot': 'Dữ liệu vừa thay đổi, hãy tải lại rồi thử lại.',
  'can-xac-thuc-hanh-dong': 'Cần xác nhận lại bằng passkey cho đúng thao tác này.',
};

const VAI_TRO: Readonly<Record<string, string>> = { chu: 'Chủ hệ thống', quan_tri: 'Quản trị viên', bien_tap: 'Biên tập viên', giam_sat: 'Giám sát' };
const TRANG_THAI: Readonly<Record<string, string>> = { cho_kich_hoat: 'Chờ kích hoạt', hoat_dong: 'Hoạt động', khoa: 'Đã khoá' };

// `@cloudflare/workers-types` khai một `Element` toàn cục (HTMLRewriter) đè chữ ký `append` của DOM ⇒ dùng appendChild.
function them(cha: Node, ...con: (Node | string)[]): void {
  for (const c of con) cha.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
}

function el<K extends keyof HTMLElementTagNameMap>(the: K, thuocTinh: O = {}, ...con: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(the);
  for (const [k, v] of Object.entries(thuocTinh)) {
    if (k === 'onclick' && typeof v === 'function') e.addEventListener('click', v as EventListener);
    else if (typeof v === 'string') e.setAttribute(k, v);
    else if (v === true) e.setAttribute(k, '');
  }
  for (const c of con) if (c !== null) them(e, c);
  return e;
}

const ngay = (s: unknown) => (typeof s === 'string' ? new Date(s).toLocaleString('vi-VN') : '');
const chu = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

function baoLoi(e: unknown): void {
  const ma = e instanceof LoiGoi ? e.ma : '';
  const thongDiep = THONG_BAO[ma] ?? (e instanceof Error && e.name === 'NotAllowedError' ? 'Đã huỷ hoặc hết thời gian xác minh passkey.' : `Lỗi: ${ma || 'không rõ'}`);
  const tb = document.getElementById('thong-bao');
  if (tb) tb.textContent = thongDiep;
  if (ma === 'chua-dang-nhap') void moTrang();
}

function baoXong(s: string): void {
  const tb = document.getElementById('thong-bao');
  if (tb) tb.textContent = s;
}

// Hộp thoại nhập lý do (thao tác nhạy luôn kèm lý do bằng chữ - L6).
function hoiLyDo(tieuDe: string): Promise<string | null> {
  return new Promise((xong) => {
    const o = el('textarea', { rows: '3', maxlength: '500', required: true, 'aria-label': 'Lý do' });
    const hop = el('dialog', { 'aria-labelledby': 'tieu-de-hop' }, el('h2', { id: 'tieu-de-hop' }, tieuDe), el('label', {}, 'Lý do (ghi vào nhật ký kiểm toán)', o));
    const huy = el('button', { type: 'button', onclick: () => { hop.close(''); } }, 'Huỷ');
    const dongY = el('button', { type: 'button', onclick: () => { hop.close(o.value.trim().length >= 3 ? 'ok' : ''); } }, 'Xác nhận');
    them(hop, el('div', { class: 'hang' }, huy, dongY));
    hop.addEventListener('close', () => {
      hop.remove();
      xong(hop.returnValue === 'ok' ? o.value.trim() : null);
    });
    them(document.body, hop);
    hop.showModal();
    o.focus();
  });
}

function nut(nhan: string, viec: () => Promise<void>, nguyHiem = false): HTMLButtonElement {
  const b = el('button', { type: 'button', ...(nguyHiem ? { class: 'nguy-hiem' } : {}) }, nhan);
  b.addEventListener('click', () => {
    b.disabled = true;
    viec()
      .catch(baoLoi)
      .finally(() => {
        b.disabled = false;
      });
  });
  return b;
}

function khung(...noiDung: Node[]): void {
  goc.replaceChildren(el('h1', {}, 'Quản trị Tsu Tmy LINK'), el('p', { id: 'thong-bao', role: 'status', 'aria-live': 'polite' }), ...noiDung);
}

// ---------- Kích hoạt + đăng nhập ----------

function trangKichHoat(ma: string): void {
  // Bỏ mã khỏi thanh địa chỉ ngay (không để lại trong lịch sử).
  history.replaceState(null, '', '/kich-hoat');
  const ten = el('input', { value: 'Passkey 1', maxlength: '60', 'aria-label': 'Tên passkey' });
  khung(
    el('h2', {}, 'Kích hoạt tài khoản'),
    el('p', {}, 'Tạo passkey trên thiết bị này. Sau khi vào được, hãy thêm passkey thứ hai trên một thiết bị khác.'),
    el('label', {}, 'Tên passkey ', ten),
    nut('Tạo passkey', async () => {
      await kichHoat(ma, ten.value.trim() || 'Passkey 1');
      history.replaceState(null, '', '/');
      await moTrang();
    }),
  );
}

function trangDangNhap(): void {
  khung(
    el('h2', {}, 'Đăng nhập'),
    el('p', {}, 'Đăng nhập bằng passkey của tài khoản trùng email Cloudflare Access.'),
    nut('Đăng nhập bằng passkey', async () => {
      await dangNhap();
      await moTrang();
    }),
  );
}

// ---------- Sau đăng nhập ----------

interface Toi {
  tai_khoan: { id: string; email: string; ten: string; vai_tro: string };
  passkey: O[];
  phien: O[];
  la_nguoi_phat_hanh: boolean;
  che_do_hai_nguoi: boolean;
}

function bang(dau: string[], dong: (Node | string)[][]): HTMLTableElement {
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, ...dau.map((d) => el('th', { scope: 'col' }, d)))),
    el('tbody', {}, ...dong.map((d) => el('tr', {}, ...d.map((o) => el('td', {}, o))))),
  );
}

function phanCuaToi(toi: Toi): HTMLElement {
  const tk = toi.tai_khoan;
  const ds = toi.passkey;
  return el(
    'section',
    {},
    el('h2', {}, 'Tài khoản của tôi'),
    el('p', {}, `${tk.ten} · ${tk.email} · ${VAI_TRO[tk.vai_tro] ?? tk.vai_tro}`),
    el(
      'p',
      {},
      toi.la_nguoi_phat_hanh ? 'Bạn đủ điều kiện phát hành danh bạ.' : ds.length < 2 && (tk.vai_tro === 'chu' || tk.vai_tro === 'quan_tri') ? 'Cần ít nhất 2 passkey trên 2 thiết bị để được phát hành danh bạ.' : '',
      toi.che_do_hai_nguoi ? ' Chế độ hai người đang bật.' : '',
    ),
    el('h3', {}, 'Passkey'),
    bang(
      ['Tên', 'Tạo lúc', 'Dùng gần nhất', ''],
      ds.map((p) => [
        chu(p['ten']),
        ngay(p['tao_luc']),
        ngay(p['dung_luc']),
        el(
          'span',
          {},
          nut('Đổi tên', async () => {
            const ten = prompt('Tên mới cho passkey', chu(p['ten']))?.trim();
            if (!ten) return;
            await goi('POST', `/api/passkey/${chu(p['id'])}/doi-ten`, { ten });
            await moTrang();
          }),
          nut(
            'Thu hồi',
            async () => {
              const ly = await hoiLyDo('Thu hồi passkey');
              if (!ly) return;
              const r = await goi('POST', `/api/passkey/${chu(p['id'])}/thu-hoi`, { ly_do: ly });
              baoXong(r.status === 202 ? 'Đã tạo đề nghị, chờ người phát hành khác duyệt và đủ 24 giờ.' : 'Đã thu hồi.');
              await moTrang(false);
            },
            true,
          ),
        ),
      ]),
    ),
    nut('Thêm passkey', async () => {
      const ly = await hoiLyDo('Thêm passkey');
      if (!ly) return;
      await themPasskey(`Passkey ${String(ds.length + 1)}`, ly);
      await moTrang();
    }),
    el('h3', {}, 'Phiên đang mở'),
    bang(
      ['Thiết bị', 'Bắt đầu', 'Hoạt động gần nhất', ''],
      toi.phien.map((p) => [
        `${chu(p['thiet_bi']).slice(0, 60)}${p['hien_tai'] === true ? ' (phiên này)' : ''}`,
        ngay(p['tao_luc']),
        ngay(p['hoat_dong_luc']),
        nut('Thu hồi', async () => {
          await goi('POST', `/api/phien/${chu(p['id'])}/thu-hoi`, {});
          await moTrang();
        }),
      ]),
    ),
  );
}

async function ketQuaGiam(r: { status: number; j: O }, xong: string): Promise<void> {
  if (r.status === 202) baoXong('Đã tạo đề nghị, chờ người phát hành khác duyệt và đủ 24 giờ.');
  else if (typeof r.j['lien_ket'] === 'string') hienLienKet(r.j['lien_ket']);
  else baoXong(xong);
  await moTrang(false);
}

function hienLienKet(lienKet: string): void {
  const o = el('input', { value: lienKet, readonly: true, 'aria-label': 'Liên kết một lần', size: '60' });
  const hop = el(
    'dialog',
    {},
    el('h2', {}, 'Liên kết một lần (hạn 24 giờ)'),
    el('p', {}, 'Gửi riêng cho đúng người; chỉ dùng được với email Access của họ. Liên kết chỉ hiện một lần.'),
    o,
    el('div', { class: 'hang' }, el('button', { type: 'button', onclick: () => { hop.close(); } }, 'Đã sao chép, đóng')),
  );
  hop.addEventListener('close', () => hop.remove());
  them(document.body, hop);
  hop.showModal();
  o.select();
}

// Chi tiết một tài khoản thấp hơn: đổi tên, đổi email, thu hồi từng passkey/phiên.
async function moChiTiet(id: string): Promise<void> {
  const r = await goi('GET', `/api/tai-khoan/${id}`);
  const t = r.j['tai_khoan'] as O;
  const ten = el('input', { value: chu(t['ten']), maxlength: '80' });
  const email = el('input', { type: 'email', value: chu(t['email']), maxlength: '254' });
  const hop = el('dialog', { 'aria-label': `Chi tiết ${chu(t['email'])}` });
  // Đóng hộp trước khi làm: thông báo kết quả/lỗi nằm ở trang chính, phía sau hộp thoại.
  const nutThuHoi = (loai: 'passkey' | 'phien', con: O) =>
    nut(
      'Thu hồi',
      async () => {
        hop.close();
        const ly = await hoiLyDo(`Thu hồi ${loai === 'passkey' ? 'passkey' : 'phiên'} của ${chu(t['email'])}`);
        if (!ly) return;
        await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}/${loai}/${chu(con['id'])}/thu-hoi`, { ly_do: ly }), 'Đã thu hồi.');
      },
      true,
    );
  them(
    hop,
    el('h2', {}, `${chu(t['ten'])} · ${chu(t['email'])}`),
    el(
      'div',
      { class: 'hang' },
      el('label', {}, 'Tên ', ten),
      nut('Lưu tên', async () => {
        hop.close();
        await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}`, { ten: ten.value }), 'Đã đổi tên.');
      }),
    ),
    el(
      'div',
      { class: 'hang' },
      el('label', {}, 'Email ', email),
      nut('Đổi email', async () => {
        hop.close();
        const ly = await hoiLyDo(`Đổi email ${chu(t['email'])} thành ${email.value}`);
        if (!ly) return;
        await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}`, { email: email.value, ly_do: ly }), 'Đã đổi email.');
      }),
    ),
    el('h3', {}, 'Passkey'),
    bang(
      ['Tên', 'Tạo lúc', ''],
      (r.j['passkey'] as O[]).map((k) => [chu(k['ten']), ngay(k['tao_luc']), typeof k['thu_hoi_luc'] === 'string' ? 'Đã thu hồi' : nutThuHoi('passkey', k)]),
    ),
    el('h3', {}, 'Phiên đang mở'),
    bang(
      ['Thiết bị', 'Hoạt động gần nhất', ''],
      (r.j['phien'] as O[]).map((k) => [chu(k['thiet_bi']).slice(0, 60), ngay(k['hoat_dong_luc']), nutThuHoi('phien', k)]),
    ),
    nut('Đóng', () => {
      hop.close();
      return Promise.resolve();
    }),
  );
  hop.addEventListener('close', () => {
    hop.remove();
  });
  them(document.body, hop);
  hop.showModal();
}

async function phanTaiKhoan(toi: Toi): Promise<HTMLElement> {
  const r = await goi('GET', '/api/tai-khoan');
  const ds = r.j['tai_khoan'] as O[];
  const email = el('input', { type: 'email', maxlength: '254', 'aria-label': 'Email' });
  const ten = el('input', { maxlength: '80', 'aria-label': 'Tên hiển thị' });
  const vai = el('select', { 'aria-label': 'Vai trò' });
  for (const v of toi.tai_khoan.vai_tro === 'chu' ? ['quan_tri', 'bien_tap', 'giam_sat'] : ['bien_tap', 'giam_sat']) them(vai, el('option', { value: v }, VAI_TRO[v] ?? v));
  const thaoTac = (t: O): HTMLElement => {
    const id = chu(t['id']);
    const hanhDong = (nhan: string, duong: string, xong: string, nguy = false) =>
      nut(
        nhan,
        async () => {
          const ly = await hoiLyDo(`${nhan}: ${chu(t['email'])}`);
          if (!ly) return;
          await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}/${duong}`, { ly_do: ly }), xong);
        },
        nguy,
      );
    const o = el('span', {}, nut('Chi tiết', () => moChiTiet(id)));
    if (t['xoa_luc']) return el('span', {}, hanhDong('Khôi phục', 'khoi-phuc', 'Đã khôi phục.'));
    them(o, t['trang_thai'] === 'khoa' ? hanhDong('Mở khoá', 'mo-khoa', 'Đã mở khoá.') : hanhDong('Khoá', 'khoa', 'Đã khoá.', true));
    them(o, 
      nut('Cấp lại', async () => {
        const ly = await hoiLyDo(`Cấp lại (thu hồi mọi passkey + phiên): ${chu(t['email'])}`);
        if (!ly) return;
        const xac = await xacThucHanhDong('tai_khoan.cap_lai', id, {});
        await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}/cap-lai`, { ly_do: ly, xac_thuc: xac }), 'Đã cấp lại.');
      }),
    );
    const chon = el('select', { 'aria-label': `Vai trò mới cho ${chu(t['email'])}` });
    for (const v of Array.from(vai.options).map((x) => x.value)) them(chon, el('option', { value: v, ...(v === t['vai_tro'] ? { selected: true } : {}) }, VAI_TRO[v] ?? v));
    them(o, 
      chon,
      nut('Đổi vai trò', async () => {
        const ly = await hoiLyDo(`Đổi vai trò ${chu(t['email'])} thành ${VAI_TRO[chon.value] ?? chon.value}`);
        if (!ly) return;
        const xac = await xacThucHanhDong('tai_khoan.doi_vai_tro', id, { vai_tro: chon.value });
        await ketQuaGiam(await goi('POST', `/api/tai-khoan/${id}/vai-tro`, { vai_tro: chon.value, ly_do: ly, xac_thuc: xac }), 'Đã đổi vai trò.');
      }),
      hanhDong('Xoá', 'xoa', 'Đã xoá (có thể khôi phục).', true),
    );
    return o;
  };
  return el(
    'section',
    {},
    el('h2', {}, 'Tài khoản'),
    bang(
      ['Tên', 'Email', 'Vai trò', 'Trạng thái', 'Passkey', 'Thao tác'],
      ds.map((t) => [
        chu(t['ten']),
        chu(t['email']),
        VAI_TRO[chu(t['vai_tro'])] ?? chu(t['vai_tro']),
        t['xoa_luc'] ? 'Đã xoá' : (TRANG_THAI[chu(t['trang_thai'])] ?? ''),
        `${chu(t['so_passkey'])}${t['la_nguoi_phat_hanh'] === true ? ' · phát hành' : ''}`,
        t['id'] === toi.tai_khoan.id ? '' : thaoTac(t),
      ]),
    ),
    el('h3', {}, 'Mời tài khoản mới'),
    el(
      'div',
      { class: 'hang' },
      el('label', {}, 'Email ', email),
      el('label', {}, 'Tên ', ten),
      el('label', {}, 'Vai trò ', vai),
      nut('Tạo liên kết mời', async () => {
        const ly = await hoiLyDo(`Mời ${email.value}`);
        if (!ly) return;
        const kq = await goi('POST', '/api/tai-khoan', { email: email.value, ten: ten.value, vai_tro: vai.value, ly_do: ly });
        hienLienKet(chu(kq.j['lien_ket']));
        await moTrang(false);
      }),
    ),
  );
}

const HANH_DONG: Readonly<Record<string, string>> = {
  'tai_khoan.khoa': 'Khoá tài khoản',
  'tai_khoan.xoa': 'Xoá tài khoản',
  'tai_khoan.doi_vai_tro': 'Đổi vai trò',
  'tai_khoan.cap_lai': 'Cấp lại (thu hồi mọi passkey và phiên)',
  'tai_khoan.doi_email': 'Đổi email',
  'tai_khoan.thu_hoi_passkey': 'Thu hồi passkey',
  'passkey.thu_hoi': 'Tự thu hồi passkey',
  'he_thong.tat_hai_nguoi': 'Tắt chế độ hai người',
};

// Nói đủ mình đang duyệt gì: thao tác, đích, nội dung mới.
function moTaDeNghi(d: O): string {
  const nd = d['noi_dung'] as Record<string, string>;
  const phan = [HANH_DONG[chu(d['hanh_dong'])] ?? chu(d['hanh_dong'])];
  if (d['doi_tuong_ten']) phan.push(chu(d['doi_tuong_ten']));
  if (nd['vai_tro']) phan.push(`thành ${VAI_TRO[nd['vai_tro']] ?? nd['vai_tro']}`);
  if (nd['email']) phan.push(`thành ${nd['email']}`);
  if (nd['passkey']) phan.push(`passkey "${chu(d['passkey_ten'])}"`);
  return phan.join(' · ');
}

async function phanDeNghi(toi: Toi): Promise<HTMLElement> {
  const r = await goi('GET', '/api/de-nghi');
  const ds = r.j['de_nghi'] as O[];
  return el(
    'section',
    {},
    el('h2', {}, 'Đề nghị chờ duyệt (luật hai người)'),
    el(
      'p',
      {},
      `Chế độ hai người: ${toi.che_do_hai_nguoi ? 'đang bật' : 'đang tắt'}. `,
      nut(toi.che_do_hai_nguoi ? 'Đề nghị tắt' : 'Bật', async () => {
        const ly = await hoiLyDo(toi.che_do_hai_nguoi ? 'Đề nghị tắt chế độ hai người' : 'Bật chế độ hai người');
        if (!ly) return;
        await ketQuaGiam(await goi('POST', `/api/he-thong/hai-nguoi/${toi.che_do_hai_nguoi ? 'tat' : 'bat'}`, { ly_do: ly }), 'Đã bật chế độ hai người.');
      }),
    ),
    ds.length === 0
      ? el('p', {}, 'Không có đề nghị nào.')
      : bang(
          ['Thao tác', 'Người đề nghị', 'Lý do', 'Trạng thái', 'Làm được từ', 'Hết hạn', ''],
          ds.map((d) => {
            const id = chu(d['id']);
            const nutDs = el('span', {});
            if (d['trang_thai'] === 'cho_duyet' && d['boi'] !== toi.tai_khoan.id && d['doi_tuong'] !== toi.tai_khoan.id)
              them(nutDs, 
                nut('Duyệt', async () => {
                  const ly = await hoiLyDo(`Duyệt: ${moTaDeNghi(d)}`);
                  if (!ly) return;
                  const xac = await xacThucHanhDong('de_nghi.duyet', id, {});
                  await goi('POST', `/api/de-nghi/${id}/duyet`, { ly_do: ly, xac_thuc: xac });
                  await moTrang();
                }),
              );
            if (d['trang_thai'] === 'da_duyet' && d['boi'] === toi.tai_khoan.id)
              them(nutDs, nut('Thực hiện', async () => {
                const xac = await xacThucHanhDong('de_nghi.thuc_hien', id, {});
                await ketQuaGiam(await goi('POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: xac }), 'Đã thực hiện.');
              }));
            if (d['boi'] === toi.tai_khoan.id || d['doi_tuong'] !== toi.tai_khoan.id) them(nutDs,
              nut('Huỷ', async () => {
                await goi('POST', `/api/de-nghi/${id}/huy`, {});
                await moTrang();
              }),
            );
            return [moTaDeNghi(d), chu(d['boi_ten']), chu(d['ly_do']), d['trang_thai'] === 'da_duyet' ? 'Đã duyệt' : 'Chờ duyệt', ngay(d['thuc_hien_tu']), ngay(d['het_han']), nutDs];
          }),
        ),
  );
}

async function phanKiemToan(): Promise<HTMLElement> {
  const [r, c] = await Promise.all([goi('GET', '/api/kiem-toan'), goi('GET', '/api/kiem-toan/kiem-chuoi')]);
  const dong = r.j['dong'] as O[];
  return el(
    'section',
    {},
    el('h2', {}, 'Nhật ký kiểm toán'),
    el('p', {}, c.j['ok'] === true ? `Chuỗi băm toàn vẹn (${chu(c.j['so_dong'])} dòng).` : `CẢNH BÁO: chuỗi băm hỏng tại dòng ${chu(c.j['hong_tai'])}.`),
    bang(
      ['Lúc', 'Ai', 'Hành động', 'Đối tượng', 'Lý do'],
      dong.map((d) => [ngay(d['luc']), chu(d['ai']), chu(d['hanh_dong']), chu(d['doi_tuong']), chu(d['ly_do'])]),
    ),
  );
}

async function moTrang(xoaThongBao = true): Promise<void> {
  const cu = document.getElementById('thong-bao')?.textContent ?? '';
  let toi: Toi;
  try {
    const r = await goi('GET', '/api/toi');
    toi = r.j as unknown as Toi;
    datCsrf(chu(r.j['csrf']));
  } catch (e) {
    if (e instanceof LoiGoi && e.status === 401) {
      trangDangNhap();
      return;
    }
    khung(el('p', {}, 'Không tải được trang. Thử tải lại.'));
    return;
  }
  const vai = toi.tai_khoan.vai_tro;
  const phan: HTMLElement[] = [phanCuaToi(toi)];
  if (vai === 'chu' || vai === 'quan_tri') phan.push(await phanTaiKhoan(toi), await phanDeNghi(toi));
  if (vai !== 'bien_tap') phan.push(await phanKiemToan());
  const ra = nut('Đăng xuất', async () => {
    await goi('POST', '/api/dang-xuat', {});
    trangDangNhap();
  });
  khung(el('div', { class: 'hang' }, ra), ...phan);
  if (!xoaThongBao) baoXong(cu);
}

const ma = location.pathname === '/kich-hoat' ? location.hash.slice(1) : '';
if (/^[A-Za-z0-9_-]{43}$/.test(ma)) trangKichHoat(ma);
else void moTrang();
