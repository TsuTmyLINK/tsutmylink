// Cổng cấu hình API đơn vị (ADR-0022, TT1). Từ chối wrangler.jsonc mở đường vòng (workers.dev, URL xem trước), để lộ đường thử ở production,
// cho staging và production dùng chung tài nguyên, hoặc (với --deploy) còn giá trị trống.
// Dùng: node scripts/kiem-cau-hinh.mjs [--deploy <production|staging>]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('..', import.meta.url));
// Bỏ chú thích `//` cả dòng (tệp chỉ dùng kiểu này).
const cfg = JSON.parse(
  readFileSync(`${goc}wrangler.jsonc`, 'utf8')
    .split('\n')
    .filter((d) => !d.trim().startsWith('//'))
    .join('\n'),
);

const loi = [];
const i = process.argv.indexOf('--deploy');
const deploy = i >= 0 ? process.argv[i + 1] : null;
if (i >= 0 && deploy !== 'production' && deploy !== 'staging') loi.push('--deploy phải là production hoặc staging');

const TAI_KHOAN = '9541f44e84433a32b013ec31bae14848';
const KHOA_AGE = /^age1[02-9ac-hj-np-z]{58}$/;
if (cfg.account_id !== TAI_KHOAN) loi.push(`account_id phải là tài khoản ghim ${TAI_KHOAN}`);
const MIGRATIONS = [{ tag: 'v1', new_sqlite_classes: ['DonVi'] }, { tag: 'v2', new_sqlite_classes: ['XuLyTep'] }];
if (JSON.stringify(cfg.migrations) !== JSON.stringify(MIGRATIONS)) loi.push('migrations phải đúng: v1 DonVi, v2 XuLyTep (đều SQLite) - thêm lớp thì sửa cả cổng này');

const st = cfg.env?.staging;
if (st === undefined) loi.push('thiếu env.staging');
const moiTruong = { production: cfg, staging: st ?? {} };

for (const [ten, c] of Object.entries(moiTruong)) {
  if (c.workers_dev !== false) loi.push(`${ten}: workers_dev phải là false`);
  if (c.preview_urls !== false) loi.push(`${ten}: preview_urls phải là false`);
  if ('route' in c) loi.push(`${ten}: không dùng khoá route (số ít) - chỉ routes custom_domain`);
  const mien = (c.routes ?? []).map((r) => r.pattern);
  const mienDung = ten === 'production' ? 'api-tmylink.tsumind.com' : 'api-thu-tmylink.tsumind.com';
  if (mien.length !== 1 || mien[0] !== mienDung || c.routes[0].custom_domain !== true) loi.push(`${ten}: đúng MỘT route custom_domain ${mienDung}`);
  const v = c.vars ?? {};
  if (v.MOI_TRUONG !== ten) loi.push(`${ten}: vars.MOI_TRUONG phải là "${ten}"`);
  if (v.TEN_MIEN !== mienDung) loi.push(`${ten}: vars.TEN_MIEN phải là ${mienDung}`);
  // Khoá thử là secret của staging; KHÔNG BAO GIỜ khai ở vars (lộ trong cấu hình) và không có ở production.
  if ('KEK_TEP' in v) loi.push(`${ten}: KEK_TEP không được nằm trong vars (chỉ secret)`);
  if ('BO_TRAN_NGAY' in v) loi.push(`${ten}: BO_TRAN_NGAY chỉ dành cho máy phát triển (chay-cuc-bo.sh)`);
  if ('KHOA_THU' in v) loi.push(`${ten}: KHOA_THU không được nằm trong vars (chỉ secret staging)`);
  if (!('SAO_LUU_NGUOI_NHAN' in v)) loi.push(`${ten}: thiếu vars.SAO_LUU_NGUOI_NHAN (khoá công khai age)`);
  if (v.SAO_LUU_NGUOI_NHAN && !KHOA_AGE.test(v.SAO_LUU_NGUOI_NHAN)) loi.push(`${ten}: SAO_LUU_NGUOI_NHAN phải là khoá CÔNG KHAI age (age1...), không bao giờ khoá riêng`);
  if (c.durable_objects?.bindings?.[0]?.class_name !== 'DonVi' || c.durable_objects.bindings[0].name !== 'DON_VI') loi.push(`${ten}: thiếu binding DON_VI ⇒ DonVi`);
  if (ten !== 'production' && 'migrations' in c) loi.push(`${ten}: không khai đè migrations (dùng chung cấp trên cùng)`);
  if (c.durable_objects?.bindings?.length !== 2) loi.push(`${ten}: đúng hai binding Durable Object`);
  if (c.durable_objects?.bindings?.[1]?.class_name !== 'XuLyTep' || c.durable_objects.bindings[1].name !== 'XU_LY_TEP') loi.push(`${ten}: thiếu binding XU_LY_TEP ⇒ XuLyTep`);
  if (c.d1_databases?.length !== 1) loi.push(`${ten}: đúng một D1`);
  if ((c.r2_buckets ?? []).map((r) => r.binding).join(',') !== 'SAO_LUU,TEP') loi.push(`${ten}: đúng hai R2 SAO_LUU, TEP`);
  if (c.r2_buckets?.[0]?.bucket_name === c.r2_buckets?.[1]?.bucket_name) loi.push(`${ten}: tệp và bản sao lưu phải ở hai bucket (bucket sao lưu có vòng đời tự xoá)`);
  const rl = (c.ratelimits ?? []).map((r) => r.name).sort().join(',');
  if (rl !== 'RL_DON_VI,RL_IP,RL_IP_PHIEN,RL_KEO,RL_LENH,RL_TAI_KHOAN') loi.push(`${ten}: ratelimits phải có RL_IP, RL_IP_PHIEN, RL_LENH, RL_TAI_KHOAN, RL_DON_VI, RL_KEO`);
  // Sao lưu dùng Alarm của DO; cron tốn hạn mức 5 cron/tài khoản của gói Free và làm deploy hỏng nửa chừng.
  if (c.triggers?.crons?.length) loi.push(`${ten}: không dùng triggers.crons (sao lưu bằng Alarm của DO)`);
  if (deploy === ten) {
    if (!/^[0-9a-f-]{36}$/.test(c.d1_databases?.[0]?.database_id ?? '')) loi.push(`${ten}: database_id còn trống - dựng D1 trước (runbook API-HA-TANG.md)`);
    if (!KHOA_AGE.test(v.SAO_LUU_NGUOI_NHAN ?? '')) loi.push(`${ten}: SAO_LUU_NGUOI_NHAN còn trống - không deploy khi chưa sao lưu được`);
  }
}

// Tách hẳn staging và production: không chung D1, R2, namespace giới hạn tần suất.
const chung = (lay) => {
  const a = lay(cfg);
  const b = lay(st ?? {});
  return a.filter((x) => b.includes(x));
};
if (chung((c) => (c.d1_databases ?? []).flatMap((d) => [d.database_name, d.database_id].filter(Boolean))).length) loi.push('staging và production dùng chung D1');
if (chung((c) => (c.r2_buckets ?? []).map((r) => r.bucket_name)).length) loi.push('staging và production dùng chung R2');
if (chung((c) => (c.ratelimits ?? []).map((r) => r.namespace_id)).length) loi.push('staging và production dùng chung namespace giới hạn tần suất');
if (st?.name === cfg.name) loi.push('staging phải có tên Worker riêng');

if (loi.length) {
  for (const l of loi) console.error(`LỖI: ${l}`);
  process.exit(1);
}
console.log(`ĐẠT: cấu hình API đơn vị${deploy ? ` (đủ để deploy ${deploy})` : ''}`);
