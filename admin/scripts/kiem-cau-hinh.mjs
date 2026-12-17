// Cổng cấu hình trước khi deploy (ADR-0019 QT1, L1-L2). Từ chối nếu wrangler.jsonc mở đường vòng qua Access hoặc còn giá trị trống.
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
}

const audP = cfg.vars?.ACCESS_AUD;
const audS = cfg.env?.staging?.vars?.ACCESS_AUD;
if (audP && audS && audP === audS) loi.push('production và staging phải là hai ứng dụng Access riêng (ACCESS_AUD khác nhau)');

// Worker ký danh bạ (ky/wrangler.jsonc): không route, không workers.dev, không URL xem trước, khoá riêng không nằm trong tệp.
const cfgKy = JSON.parse(
  readFileSync(`${goc}ky/wrangler.jsonc`, 'utf8')
    .split('\n')
    .filter((d) => !d.trim().startsWith('//'))
    .join('\n'),
);
for (const [ten, c] of [['ky', cfgKy], ['ky.staging', cfgKy.env?.staging ?? {}]]) {
  if (c.workers_dev !== false) loi.push(`${ten}: workers_dev phải là false (Worker ký chỉ đạt được qua service binding)`);
  if (c.preview_urls !== false) loi.push(`${ten}: preview_urls phải là false`);
  if ('route' in c || 'routes' in c) loi.push(`${ten}: Worker ký KHÔNG được có route`);
  if (c.vars && 'KHOA_KY' in c.vars) loi.push(`${ten}: KHOA_KY là secret, không để trong vars`);
}
const dsEnvKy = Object.keys(cfgKy.env ?? {});
if (dsEnvKy.length !== 1 || dsEnvKy[0] !== 'staging') loi.push('ky: chỉ được một môi trường phụ là staging');
if (cfgKy.env?.staging?.d1_databases?.[0]?.database_id && cfgKy.env.staging.d1_databases[0].database_id !== idS) loi.push('ky.staging: D1 phải là CSDL của Worker quản trị thử');
if (cfg.env?.staging?.services?.some((x) => x.binding === 'KY' && x.service !== cfgKy.env?.staging?.name)) loi.push('staging: binding KY phải trỏ đúng Worker ký thử');

if (loi.length > 0) {
  for (const l of loi) console.error(`LỖI: ${l}`);
  process.exit(1);
}
console.log(moiTruong ? `Cấu hình ${moiTruong} đạt.` : 'Bất biến cấu hình đạt.');
