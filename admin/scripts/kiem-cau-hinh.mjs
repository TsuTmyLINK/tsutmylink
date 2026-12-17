// Cổng cấu hình trước khi deploy (ADR-0019 QT1, L1-L2; ADR-0020 L6-A: hai ứng dụng Access, AUD riêng).
// Cài đặt PHÍA Cloudflare Access (tắt One-time PIN, policy theo danh sách email, phiên 15 phút ứng dụng nhạy, MFA độc lập) không đọc được
// từ tệp này: kiểm theo danh sách ở runbook QUAN-TRI-HA-TANG.md mục Access (có ảnh chụp) trước mỗi lần đổi cấu hình. Từ chối nếu wrangler.jsonc mở đường vòng qua Access hoặc còn giá trị trống.
// Dùng: node scripts/kiem-cau-hinh.mjs [--deploy <production|staging>]  (không --deploy: chỉ kiểm bất biến, cho phép giá trị trống)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('..', import.meta.url));
// Bỏ chú thích `//` đầu dòng (tệp wrangler.jsonc của repo chỉ dùng chú thích cả dòng).
const chuoi = readFileSync(`${goc}wrangler.jsonc`, 'utf8')
  .split('\n')
  .filter((d) => !d.trim().startsWith('//'))
  .join('\n');
const cfg = JSON.parse(chuoi);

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

if (loi.length > 0) {
  for (const l of loi) console.error(`LỖI: ${l}`);
  process.exit(1);
}
console.log(moiTruong ? `Cấu hình ${moiTruong} đạt.` : 'Bất biến cấu hình đạt.');
