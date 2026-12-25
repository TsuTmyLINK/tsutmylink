// Cổng cấu hình trước khi deploy (ADR-0019 QT1, L1-L2; ADR-0020 L6-A: hai ứng dụng Access, AUD riêng).
// Cài đặt PHÍA Cloudflare Access (tắt One-time PIN, policy theo danh sách email, phiên 15 phút ứng dụng nhạy, MFA độc lập) không đọc được
// từ tệp này: kiểm theo danh sách ở runbook QUAN-TRI-HA-TANG.md mục Access (có ảnh chụp) trước mỗi lần đổi cấu hình. Từ chối nếu wrangler.jsonc mở đường vòng qua Access hoặc còn giá trị trống.
// Dùng: node scripts/kiem-cau-hinh.mjs [--deploy <production|staging>]  (không --deploy: chỉ kiểm bất biến, cho phép giá trị trống)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('..', import.meta.url));
// Bỏ chú thích `//` đầu dòng (tệp wrangler.jsonc của repo chỉ dùng chú thích cả dòng).
function docJsonc(duong) {
  return JSON.parse(
    readFileSync(duong, 'utf8')
      .split('\n')
      .filter((d) => !d.trim().startsWith('//'))
      .join('\n'),
  );
}
const cfg = docJsonc(`${goc}wrangler.jsonc`);

const loi = [];
const i = process.argv.indexOf('--deploy');
const moiTruong = i >= 0 ? process.argv[i + 1] : null;
if (i >= 0 && moiTruong !== 'production' && moiTruong !== 'staging') loi.push('--deploy phải là production hoặc staging');

function kiemMot(ten, c, banDau) {
  if (c.workers_dev !== false) loi.push(`${ten}: workers_dev phải là false (đường vòng qua Access)`);
  if (c.preview_urls !== false) loi.push(`${ten}: preview_urls phải là false (URL xem trước vòng qua Access)`);
  if (c.assets?.run_worker_first !== true) loi.push(`${ten}: assets.run_worker_first phải là true (JWT kiểm trước tệp tĩnh)`);
  if ('route' in c) loi.push(`${ten}: không dùng khoá route (số ít) - chỉ routes custom_domain`);
  const mien = (c.routes ?? []).map((r) => r.pattern);
  if (mien.length !== 1 || !/^[a-z0-9-]+\.tsumind\.com$/.test(mien[0] ?? '')) loi.push(`${ten}: đúng MỘT route tên miền dưới tsumind.com`);
  if (!c.routes?.every((r) => r.custom_domain === true)) loi.push(`${ten}: route phải là custom_domain`);
  const v = c.vars ?? {};
  if (v.ACCESS_TEAM !== banDau.team) loi.push(`${ten}: ACCESS_TEAM lệch network-egress.json (${banDau.team})`);
  // ADR-0020 (L6-A): ứng dụng Access thứ hai cho `/nhay/` phải có `aud` RIÊNG - giao nhau với ứng dụng thường thì mọi JWT thường thành "nhạy".
  if (!('ACCESS_AUD_NHAY' in v)) loi.push(`${ten}: thiếu khoá ACCESS_AUD_NHAY (để trống nếu chưa tạo ứng dụng Access thứ hai)`);
  const thuong = ds(v.ACCESS_AUD);
  const nhay = ds(v.ACCESS_AUD_NHAY);
  if (nhay.some((a) => thuong.includes(a))) loi.push(`${ten}: ACCESS_AUD_NHAY giao với ACCESS_AUD - phải là ứng dụng Access KHÁC`);
  if (new Set(nhay).size !== nhay.length || new Set(thuong).size !== thuong.length) loi.push(`${ten}: AUD lặp`);
  for (const a of thuong.concat(nhay)) if (!/^[0-9a-f]{64}$/.test(a)) loi.push(`${ten}: AUD không đúng dạng 64 ký tự hex: ${a.slice(0, 12)}...`);
}

function ds(s) {
  return String(s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

const egress = JSON.parse(readFileSync(`${goc}../network-egress.json`, 'utf8'));
const hostAdmin = egress.signed_feed?.admin_egress?.flatMap((e) => e.hosts) ?? [];
const team = hostAdmin.find((h) => h.endsWith('.cloudflareaccess.com'));
if (!team) loi.push('network-egress.json: thiếu signed_feed.admin_egress cho *.cloudflareaccess.com');
const ban = { team };

kiemMot('production', cfg, ban);
const dsEnv = Object.keys(cfg.env ?? {});
if (dsEnv.length !== 1 || dsEnv[0] !== 'staging') loi.push(`chỉ được một môi trường phụ là staging (đang có: ${dsEnv.join(', ') || 'không'})`);
for (const ten of dsEnv) kiemMot(ten, cfg.env[ten] ?? {}, ban);
if (cfg.env?.staging?.vars?.MOI_TRUONG !== 'staging') loi.push('staging: MOI_TRUONG phải là staging');
if (cfg.vars?.MOI_TRUONG !== 'production') loi.push('production: MOI_TRUONG phải là production');
const dbP = cfg.d1_databases?.[0]?.database_name;
const dbS = cfg.env?.staging?.d1_databases?.[0]?.database_name;
if (!dbP || !dbS || dbP === dbS) loi.push('production và staging phải dùng CSDL D1 RIÊNG');
const idP = cfg.d1_databases?.[0]?.database_id;
const idS = cfg.env?.staging?.d1_databases?.[0]?.database_id;
if (idP && idS && idP === idS) loi.push('production và staging phải dùng CSDL D1 RIÊNG (database_id khác nhau)');

if (moiTruong) {
  const c = moiTruong === 'staging' ? cfg.env?.staging : cfg;
  if (!c?.d1_databases?.[0]?.database_id) loi.push(`${moiTruong}: database_id trống - dựng hạ tầng trước (docs/runbooks/QUAN-TRI-HA-TANG.md)`);
  if (!c?.vars?.ACCESS_AUD) loi.push(`${moiTruong}: ACCESS_AUD trống - tạo ứng dụng Access trước (docs/runbooks/QUAN-TRI-HA-TANG.md)`);
  // Thiếu ứng dụng nhạy thì Worker vẫn đóng mọi đường nhạy (an toàn) nhưng không ai phát hành/quản lý tài khoản được ⇒ không deploy.
  if (!c?.vars?.ACCESS_AUD_NHAY) loi.push(`${moiTruong}: ACCESS_AUD_NHAY trống - tạo ứng dụng Access thứ hai cho /nhay/* trước (runbook mục Access, ADR-0020)`);
}

const audP = cfg.vars?.ACCESS_AUD;
const audS = cfg.env?.staging?.vars?.ACCESS_AUD;
if (audP && audS && audP === audS) loi.push('production và staging phải là hai ứng dụng Access riêng (ACCESS_AUD khác nhau)');
const tatCa = [cfg.vars, cfg.env?.staging?.vars].flatMap((v) => ds(v?.ACCESS_AUD).concat(ds(v?.ACCESS_AUD_NHAY)));
if (new Set(tatCa).size !== tatCa.length) loi.push('mỗi ứng dụng Access (thường/nhạy × production/staging) phải có AUD riêng, không dùng chung');

// Worker ký (ADR-0019 mục 2.4): KHÔNG route, KHÔNG workers.dev/preview; chỉ đạt được qua service binding `KY`.
const ky = docJsonc(`${goc}ky/wrangler.jsonc`);
const kyEnv = Object.keys(ky.env ?? {});
if (kyEnv.length !== 1 || kyEnv[0] !== 'staging') loi.push(`ky: chỉ được một môi trường phụ là staging (đang có: ${kyEnv.join(', ') || 'không'})`);
for (const [ten, c] of [['ky production', ky], ['ky staging', ky.env?.staging ?? {}]]) {
  if (c.workers_dev !== false) loi.push(`${ten}: workers_dev phải là false`);
  if (c.preview_urls !== false) loi.push(`${ten}: preview_urls phải là false`);
  if ('route' in c || 'routes' in c) loi.push(`${ten}: Worker ký KHÔNG được có route`);
  // Chỉ được khai khoá CÔNG KHAI ở vars: khoá riêng (kể cả hạt 32 byte base64url, cùng 43 ký tự) chỉ nằm trong secret `KHOA_KY`.
  const thua = Object.keys(c.vars ?? {}).filter((k) => k !== 'KHOA_CONG_KHAI');
  if (thua.length > 0) loi.push(`${ten}: vars của Worker ký chỉ được có KHOA_CONG_KHAI (thừa: ${thua.join(', ')}) - khoá riêng là secret, KHÔNG để trong tệp`);
  const kcc = ds(c.vars?.KHOA_CONG_KHAI);
  if (kcc.length > 2 || kcc.some((k) => !/^[A-Za-z0-9_-]{43}$/.test(k))) loi.push(`${ten}: KHOA_CONG_KHAI phải là 1-2 khoá Ed25519 thô base64url (43 ký tự)`);
}
// Staging không được trùng tên Worker production: deploy staging sẽ đè Worker production (và nối D1 thử vào nó).
if (!ky.name || ky.env?.staging?.name === ky.name) loi.push('ky: tên Worker ký staging phải khác production');
if (!cfg.name || cfg.env?.staging?.name === cfg.name) loi.push('quản trị: tên Worker staging phải khác production');
const tenKy = new Set([ky.name, ky.env?.staging?.name].filter(Boolean));
// Binding KY của từng môi trường quản trị phải trỏ đúng Worker ký CÙNG môi trường, và Worker ký đó phải đủ DB (cùng D1) + KHO + khoá công khai.
for (const [ten, c, kc] of [['production', cfg, ky], ['staging', cfg.env?.staging ?? {}, ky.env?.staging ?? {}]]) {
  // Mọi service binding tới một Worker ký (dù tên binding gì) và mọi binding tên KY: đúng MỘT, tên `KY`, trỏ Worker ký cùng môi trường.
  const sv = (c.services ?? []).filter((s) => s.binding === 'KY' || tenKy.has(s.service));
  if (sv.length === 0) continue;
  if (sv.length > 1 || sv[0].binding !== 'KY' || sv[0].service !== kc.name) loi.push(`${ten}: đúng một service binding KY, trỏ Worker ký cùng môi trường (${String(kc.name)})`);
  const dbQt = c.d1_databases?.find((d) => d.binding === 'DB')?.database_id;
  const dbKy = kc.d1_databases?.find((d) => d.binding === 'DB')?.database_id;
  if (!dbQt || dbKy !== dbQt) loi.push(`${ten}: Worker ký phải dùng CÙNG D1 với Worker quản trị (binding DB)`);
  if (!kc.r2_buckets?.some((b) => b.binding === 'KHO' && b.bucket_name)) loi.push(`${ten}: Worker ký thiếu bucket R2 binding KHO`);
  if (ds(kc.vars?.KHOA_CONG_KHAI).length === 0) loi.push(`${ten}: Worker ký thiếu KHOA_CONG_KHAI`);
}
// Binding tới máy chủ đơn vị: đúng máy chủ CÙNG môi trường - trang thử nối nhầm vào production là đọc được dữ liệu thật.
const API_DUNG = { production: 'tsutmylink-api', staging: 'tsutmylink-api-thu' };
for (const [ten, c] of [['production', cfg], ['staging', cfg.env?.staging ?? {}]]) {
  const sv = (c.services ?? []).filter((s) => s.binding === 'API' || Object.values(API_DUNG).includes(s.service));
  if (sv.length !== 1 || sv[0].binding !== 'API' || sv[0].service !== API_DUNG[ten] || sv[0].entrypoint !== 'QuanTriApi')
    loi.push(`${ten}: đúng một service binding API, trỏ ${API_DUNG[ten]}, entrypoint QuanTriApi`);
}
// Đường khác tới dữ liệu đơn vị: Durable Object/R2/D1 của máy chủ đơn vị khai thẳng ở đây là bỏ qua `QuanTriApi`; đặt trùng tên Worker là deploy đè máy chủ.
const TEN_DUNG = { production: 'tsutmylink-quantri', staging: 'tsutmylink-quantri-thu' };
for (const [ten, c] of [['production', cfg], ['staging', cfg.env?.staging ?? {}]]) {
  if (c.name !== TEN_DUNG[ten]) loi.push(`${ten}: tên Worker phải là ${TEN_DUNG[ten]}`);
  if ('durable_objects' in c || 'r2_buckets' in c) loi.push(`${ten}: trang quản trị KHÔNG được khai durable_objects/r2_buckets`);
  if (c.d1_databases?.length !== 1 || c.d1_databases[0].database_name !== TEN_DUNG[ten]) loi.push(`${ten}: đúng một D1, tên ${TEN_DUNG[ten]}`);
}
const r2P = ky.r2_buckets?.find((b) => b.binding === 'KHO')?.bucket_name;
const r2S = ky.env?.staging?.r2_buckets?.find((b) => b.binding === 'KHO')?.bucket_name;
if (r2P && r2S && r2P === r2S) loi.push('production và staging phải dùng bucket R2 RIÊNG');
const kccP = ds(ky.vars?.KHOA_CONG_KHAI);
if (ds(ky.env?.staging?.vars?.KHOA_CONG_KHAI).some((k) => kccP.includes(k))) loi.push('khoá thử staging KHÔNG được trùng khoá production');

if (loi.length > 0) {
  for (const l of loi) console.error(`LỖI: ${l}`);
  process.exit(1);
}
console.log(moiTruong ? `Cấu hình ${moiTruong} đạt.` : 'Bất biến cấu hình đạt.');
