// Chụp danh mục kênh cài (P8 M7, PACKAGING.md 8.1): GitHub Release mới nhất + catalog.json của scoop-bucket + mã winget có trong
// microsoft/winget-pkgs ⇒ src/data/kenh-cai.generated.json (commit bản chụp để build tái lập, không gọi mạng lúc build/lúc chạy).
// Chạy tay khi có bản phát hành / kênh mới: `npm run kenh:cai`. Trang Tải về CHỈ in lệnh của kênh có trong bản chụp - không chép
// tay tên gói hay lệnh (lệnh chép tay lệch im lặng khi gói đổi tên/rút gói).
// Chỉ GET công khai, không token. Kiểm thử ngoại tuyến: `node scripts/kenh-cai.mjs --tu-tep <thư mục chứa release.json, catalog.json, winget.json> --ra <tệp>`.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const goc = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(goc, '../packaging/package.json'), 'utf8'));
const REPO = pkg.release.repo;
const HOMEPAGE = pkg.homepage.replace(/\/$/, '');
const SCOOP_CATALOG = 'https://raw.githubusercontent.com/tsumind-org/scoop-bucket/main/catalog.json';
const thuMucWinget = (id) => { const p = id.split('.'); return `manifests/${p[0][0].toLowerCase()}/${p.join('/')}`; };
const thamSo = (ten) => (process.argv.includes(ten) ? process.argv[process.argv.indexOf(ten) + 1] : null);
const tuTep = thamSo('--tu-tep');
const tepRa = thamSo('--ra') ?? join(goc, 'src/data/kenh-cai.generated.json');

async function lay(ten, url) {
  if (tuTep) { try { return JSON.parse(readFileSync(join(tuTep, `${ten}.json`), 'utf8')); } catch { return null; } }
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tsutmylink-website-build' }, signal: AbortSignal.timeout(15_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

// Nút tải trên website dẫn `/tai/<thẻ>/<tệp>` (cùng miền); public/_redirects chuyển tiếp 302 tới tệp Release (lớp máy). Trang
// người dùng thấy không chứa địa chỉ GitHub của hệ (PRODUCT_POLICY 3.10, ADR-0036, phiếu HD-0220). Thẻ đã kiểm khuôn vYY.M.DDNN,
// tên tệp đã khớp khuôn `assets` ⇒ chỉ còn ký tự an toàn cho đường dẫn; kiểm lại để không lọt ký tự lạ.
function tai(the, ten) {
  if (!/^v\d{2}\.\d{1,2}\.\d{4}$/.test(the) || !/^[A-Za-z0-9._-]+$/.test(ten)) throw new Error(`Đường tải lạ: ${the}/${ten}`);
  return `/tai/${the}/${ten}`;
}

// Khớp tên tệp với khuôn `assets` của packaging/package.json - tệp lạ không lên trang.
function phanLoai(ten, v) {
  for (const [ma, a] of Object.entries(pkg.assets)) if (a.file.replace('{version}', v) === ten) return { ma, loai: a.kind };
  return null;
}

const rel = await lay('release', `https://api.github.com/repos/${REPO}/releases/latest`);
let release = null;
if (rel && !rel.draft && !rel.prerelease) {
  const v = String(rel.tag_name).replace(/^v/, '');
  if (!/^\d{2}\.[1-9]\d?\.[0-3]\d{3}$/.test(v)) throw new Error(`Release ${rel.tag_name} sai khuôn vYY.M.DDNN`);
  const tep = [];
  for (const a of rel.assets ?? []) {
    const k = phanLoai(a.name, v);
    if (k) tep.push({ ten: a.name, ...k, co: a.size, url: tai(rel.tag_name, a.name), sha256: (a.digest ?? '').replace(/^sha256:/, '') || null });
  }
  if (!tep.some((t) => t.loai === 'installer')) throw new Error(`Release ${rel.tag_name} thiếu bộ cài theo packaging/package.json`);
  const sums = (rel.assets ?? []).find((a) => a.name === pkg.release.sums);
  // APK (P9, ADR-0012): kèm vân tay SHA-256 chứng thư ký đã ghim trong repo để trang Tải về in lệnh `apksigner` đối chiếu.
  let vanTayApk = null;
  if (tep.some((t) => t.loai === 'apk')) {
    vanTayApk = readFileSync(join(goc, '../data/android/apk-signing-cert.sha256'), 'utf8').trim();
    if (!/^[0-9a-f]{64}$/.test(vanTayApk)) throw new Error('data/android/apk-signing-cert.sha256 sai khuôn (64 hex thường)');
  }
  release = { phienBan: v, the: rel.tag_name, ngay: String(rel.published_at).slice(0, 10), sums: sums ? tai(rel.tag_name, sums.name) : null, tep, vanTayApk };
}

const cat = await lay('catalog', SCOOP_CATALOG);
const goiScoop = (cat?.packages ?? []).find((p) => String(p.homepage ?? '').replace(/\/$/, '') === HOMEPAGE && !p.replacedBy) ?? null;
const scoop = goiScoop && release ? { ten: goiScoop.name, phienBan: goiScoop.version, cai: goiScoop.install, caiDu: goiScoop.installFull } : null;

const wg = await lay('winget', `https://api.github.com/repos/microsoft/winget-pkgs/contents/${thuMucWinget(pkg.winget)}`);
const winget = wg && release ? { id: pkg.winget, cai: `winget install --id ${pkg.winget} -e` } : null;

const ra = { schema: 1, nguon: 'scripts/kenh-cai.mjs', release, winget, scoop };
writeFileSync(tepRa, JSON.stringify(ra, null, 2) + '\n');
console.log(`[kenh-cai] release=${release?.phienBan ?? 'chưa có'} apk=${release?.vanTayApk ? 'có' : 'chưa'} winget=${winget ? 'có' : 'chưa'} scoop=${scoop ? 'có' : 'chưa'}`);
