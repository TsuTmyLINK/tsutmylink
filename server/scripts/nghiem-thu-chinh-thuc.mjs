// CHỦ DỰ ÁN chạy trên máy của mình: nghiệm thu máy chủ chính thức bằng "Đơn vị thử nghiệm" (runbook API-HA-TANG mục 3a). Chỉ dữ liệu giả.
// Máy chủ chính thức không có đường /thu/, nên kịch bản đi đúng đường của app: mã kích hoạt lấy ở trang quản trị, khoá P-256, phiên, lệnh, tệp.
//   node scripts/nghiem-thu-chinh-thuc.mjs --buoc truoc    hỏi 3 mã (văn thư, lãnh đạo, công chức), tạo văn bản và tệp, thử quyền
//   node scripts/nghiem-thu-chinh-thuc.mjs --buoc sau      hỏi 1 mã (văn thư) sau khi khôi phục có chuyển: dữ liệu và tệp còn đúng
// Mã gõ vào không hiện ra và không được ghi lại. Khoá thiết bị giả chỉ ở bộ nhớ. Dừng ngay nếu tên đơn vị không có chữ "thử".
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { buoc: { type: 'string' }, 'cuc-bo': { type: 'string' } } });
const dung = (m) => {
  console.error(`LỖI: ${m}`);
  process.exit(2);
};
if (a.buoc !== 'truoc' && a.buoc !== 'sau') dung('cần --buoc truoc hoặc --buoc sau');
if (a['cuc-bo'] !== undefined && !/^\d{4,5}$/.test(a['cuc-bo'])) dung('--cuc-bo là số cổng của chay-cuc-bo.sh');
const cucBo = a['cuc-bo'] !== undefined;
const GOC = cucBo ? `http://127.0.0.1:${a['cuc-bo']}` : 'https://api-tmylink.tsumind.com';
// Tên miền nằm trong chuỗi ký của phiên; máy chủ cục bộ chạy cấu hình staging.
const TEN_MIEN = cucBo ? 'api-thu-tmylink.tsumind.com' : 'api-tmylink.tsumind.com';
const THU_MUC = path.join(homedir(), '.local/state/tsumind');
const TEP_NHO = path.join(THU_MUC, cucBo ? 'tsutmylink-nghiem-thu-cuc-bo.json' : 'tsutmylink-nghiem-thu.json');
setDefaultAutoSelectFamilyAttemptTimeout(5000);

let soLoi = 0;
function kiem(dk, moTa) {
  console.log(`${dk ? 'ĐẠT  ' : 'TRƯỢT'} ${moTa}`);
  if (!dk) soLoi++;
}

function uuid7() {
  const b = randomBytes(16);
  b.writeUIntBE(Date.now(), 0, 6);
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const sha = (x) => createHash('sha256').update(x).digest('hex');
const b64u = (x) => Buffer.from(x).toString('base64url');

// Hỏi mà không hiện chữ gõ vào. Không phải cửa sổ lệnh (thử tự động) thì đọc từng dòng.
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
if (process.stdin.isTTY) rl._writeToOutput = () => undefined;
const dong = rl[Symbol.asyncIterator]();
async function hoiMa(ai) {
  process.stdout.write(`Mã kích hoạt của ${ai} (không hiện khi gõ), rồi Enter: `);
  const r = await dong.next();
  process.stdout.write('\n');
  const ma = r.done ? '' : r.value.trim();
  if (ma === '') dung('không có mã');
  return ma;
}

async function gui(duong, than, phien) {
  const r = await fetch(`${GOC}${duong}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(phien ? { authorization: `Bearer ${phien}` } : {}) },
    body: JSON.stringify(than),
  });
  return { status: r.status, j: await r.json() };
}

const loiCua = (r) => [r.j.loi ?? r.status, r.j.chi_tiet].filter(Boolean).join(' - ');
async function vaoMay(ai, vaiTro, ma) {
  const khoa = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const spki = b64u(await webcrypto.subtle.exportKey('spki', khoa.publicKey));
  const kh = await gui('/v1/thiet-bi/kich-hoat', { v: 1, ma, khoa_cong_khai: spki, ten_thiet_bi: 'Máy nghiệm thu', nen_tang: 'windows' });
  if (kh.status !== 201) dung(`kích hoạt ${ai} bị từ chối: ${loiCua(kh)}`);
  if (!/thử/i.test(kh.j.don_vi.ten.normalize('NFC'))) dung('mã này thuộc đơn vị không có chữ "thử" trong tên: đã dừng. Mã đã bị dùng và đơn vị đó có thêm "Máy nghiệm thu": thu hồi máy này ở trang quản trị rồi cấp mã mới');
  if (kh.j.tai_khoan.vai_tro !== vaiTro) dung(`tài khoản này có vai trò ${kh.j.tai_khoan.vai_tro}, cần ${vaiTro}`);
  const dungLai = await gui('/v1/thiet-bi/kich-hoat', { v: 1, ma, khoa_cong_khai: spki, ten_thiet_bi: 'x', nen_tang: 'windows' });
  kiem(dungLai.status === 401, `${ai}: kích hoạt được, mã dùng lại bị từ chối`);
  const id = kh.j.thiet_bi;
  const tt = (await gui('/v1/phien/thach-thuc', { v: 1, thiet_bi: id })).j.thach_thuc;
  const ky = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, khoa.privateKey, new TextEncoder().encode(`tmylink-phien-v1\n${id}\n${tt}\n${TEN_MIEN}`));
  const p = await gui('/v1/phien', { v: 1, thiet_bi: id, thach_thuc: tt, chu_ky: b64u(ky) });
  if (p.status !== 200) dung(`đăng nhập ${ai} bị từ chối: ${loiCua(p)}`);
  return { phien: p.j.phien, tk: kh.j.tai_khoan, dv: kh.j.don_vi.id };
}

const lenh = async (m, l) => {
  const r = await gui('/v1/lenh', { v: 1, lenh: [{ khoa: uuid7(), du_lieu: {}, ...l }] }, m.phien);
  return r.j.ket_qua?.[0] ?? { ma_loi: r.j.loi };
};
const guiTep = async (m, id, vanBan, than) => {
  const r = await fetch(`${GOC}/v1/tep/${id}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${m.phien}`, 'x-van-ban': vanBan, 'x-ten-tep': encodeURIComponent('nghiệm thu.pdf'), 'x-sha256': sha(than) },
    body: than,
  });
  return r.status;
};
const taiTep = async (m, id) => {
  const r = await fetch(`${GOC}/v1/tep/${id}`, { headers: { authorization: `Bearer ${m.phien}` } });
  return { status: r.status, bam: sha(Buffer.from(await r.arrayBuffer())) };
};
async function docVanBan(m) {
  const ra = new Map();
  for (let trang = ''; ; ) {
    const r = await fetch(`${GOC}/v1/anh-chup${trang}`, { headers: { authorization: `Bearer ${m.phien}` } });
    if (r.status !== 200) dung(`ảnh chụp trả ${r.status}`);
    const j = await r.json();
    for (const b of j.ban_ghi) if (b.kieu === 'van_ban') ra.set(b.id, b.du_lieu);
    if (j.trang_tiep === null) return ra;
    trang = `?trang=${encodeURIComponent(j.trang_tiep)}`;
  }
}
const pdf = (co) => {
  const p = Buffer.alloc(co, 0x20);
  p.write('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n');
  p.write(randomBytes(32).toString('hex'), 200);
  p.write('\n%%EOF\n', co - 7);
  return p;
};

const suc = await (await fetch(`${GOC}/v1/suc-khoe`)).json();
kiem(suc.moi_truong === (cucBo ? 'staging' : 'production'), `máy chủ ${suc.moi_truong}`);
kiem((await fetch(`${GOC}/thu/don-vi`, { method: 'POST' })).status === (cucBo ? 401 : 404), cucBo ? 'đường thử đòi khoá' : 'máy chủ chính thức không có đường thử');

if (a.buoc === 'truoc') {
  // Hỏi đủ mã trước: phiên chỉ sống 10 phút.
  const [maVt, maLd, maCc] = [await hoiMa('văn thư'), await hoiMa('lãnh đạo'), await hoiMa('công chức')];
  const vt = await vaoMay('văn thư', 'van_thu', maVt);
  const ld = await vaoMay('lãnh đạo', 'lanh_dao', maLd);
  const cc = await vaoMay('công chức', 'cong_chuc', maCc);
  if (vt.dv !== ld.dv || vt.dv !== cc.dv) dung('ba mã không cùng một đơn vị');
  if (!cc.tk.bo_phan) dung('tài khoản công chức phải thuộc một bộ phận');

  const vb = uuid7();
  const chu = `Văn bản giả nghiệm thu ${new Date().toISOString().slice(0, 16)}`;
  kiem((await lenh(cc, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } })).ma_loi === 'khong_du_quyen', 'công chức không tạo được văn bản');
  const t = await lenh(vt, { loai: 'tao_van_ban', id: vb, du_lieu: { chieu: 'den', so_ky_hieu: '1/THU', trich_yeu: chu, do_khan: 0 } });
  kiem(t.ket_qua === 'ap', 'văn thư tạo văn bản');
  kiem(!(await docVanBan(cc)).has(vb), 'công chức chưa được giao thì không thấy');
  const giao = await lenh(ld, { loai: 'giao_viec', id: vb, base_version: t.ban_ghi?.version, du_lieu: { bo_phan_chu_tri: cc.tk.bo_phan, nguoi_chu_tri: cc.tk.id, han_xu_ly: '2099-01-01' } });
  kiem(giao.ket_qua === 'ap', `lãnh đạo giao việc${giao.ma_loi ? ` (${giao.ma_loi})` : ''}`);
  kiem((await docVanBan(cc)).get(vb)?.trich_yeu === chu, 'công chức được giao thì thấy');

  const nho = pdf(100_000);
  const lon = pdf(30 * 1024 * 1024);
  const tep = { nho: { id: uuid7(), bam: sha(nho) }, lon: { id: uuid7(), bam: sha(lon) } };
  kiem((await guiTep(cc, tep.nho.id, vb, nho)) === 201, 'gửi tệp 100 KB');
  let luc = Date.now();
  kiem((await guiTep(cc, tep.lon.id, vb, lon)) === 201, `gửi tệp 30 MiB, ${String(Date.now() - luc)} ms`);
  kiem((await taiTep(vt, tep.nho.id)).bam === tep.nho.bam, 'văn thư tải tệp nhỏ, đúng từng byte');
  luc = Date.now();
  kiem((await taiTep(ld, tep.lon.id)).bam === tep.lon.bam, `lãnh đạo tải tệp 30 MiB, đúng từng byte, ${String(Date.now() - luc)} ms`);

  const version = (await docVanBan(vt)).get(vb)?.version;
  if (!Number.isInteger(version)) dung('không đọc được version của văn bản');
  mkdirSync(THU_MUC, { recursive: true, mode: 0o700 });
  writeFileSync(TEP_NHO, `${JSON.stringify({ don_vi: vt.dv, van_ban: vb, trich_yeu: chu, version, tep })}\n`, { mode: 0o600 });
  console.log(`\nĐơn vị: ${vt.dv}\nĐã ghi mốc so sánh vào ${TEP_NHO}`);
} else {
  let nho;
  try {
    nho = JSON.parse(readFileSync(TEP_NHO, 'utf8'));
  } catch {
    dung('chưa có mốc so sánh: chạy --buoc truoc trước');
  }
  const vt = await vaoMay('văn thư', 'van_thu', await hoiMa('văn thư'));
  if (vt.dv !== nho.don_vi) dung('mã thuộc đơn vị khác với lượt trước');
  const vb = (await docVanBan(vt)).get(nho.van_ban);
  // Khôi phục có chuyển nâng version thêm 1.000.000 (BIEN_THE_HE). Không nâng ⇒ vẫn là kho cũ, các mục dưới không chứng minh được gì.
  kiem(vb?.version >= nho.version + 1_000_000, 'đơn vị đang chạy trên bản đã khôi phục (có chuyển)');
  kiem(vb?.trich_yeu === nho.trich_yeu && vb.han_xu_ly === '2099-01-01', 'sau khôi phục: văn bản và việc đã giao còn nguyên');
  for (const [ten, t] of Object.entries(nho.tep)) kiem((await taiTep(vt, t.id)).bam === t.bam, `sau khôi phục: tệp ${ten === 'nho' ? '100 KB' : '30 MiB'} mở được, đúng từng byte`);
  const moi = await lenh(vt, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Văn bản giả sau khôi phục' } });
  kiem(moi.ket_qua === 'ap', 'sau khôi phục: ghi tiếp được');
}
rl.close();
console.log(soLoi === 0 ? `\nBƯỚC ${a.buoc.toUpperCase()}: ĐẠT` : `\nBƯỚC ${a.buoc.toUpperCase()}: ${String(soLoi)} MỤC TRƯỢT`);
process.exit(soLoi === 0 ? 0 : 1);
