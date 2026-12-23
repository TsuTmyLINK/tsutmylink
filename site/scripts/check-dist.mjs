// Kiểm tra bản build tmylink.tsumind.com (khuôn từ website TsuFiles) (ECOSYSTEM_IDENTITY mục 2.2 và 4): mọi trang có title đúng khuôn, og:site_name = TsuMIND, canonical
// không www, description 120-160 ký tự, không CSS nội tuyến (CSP), script duy nhất là /theme.js nạp chặn trong <head>
// trước stylesheet và được CSP cho phép, liên kết mở tab mới có rel đủ,
// chỉ dùng gạch ngang ngắn trong chữ hiển thị (AGENTS.md mục 7), liên kết nội bộ không gãy; chỉ tiếng Việt (không hreflang), JSON-LD trang chủ,
// sitemap đủ trang (PRODUCT_POLICY 5.1).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../src/lib/ten-mien.mjs';

const dist = join(dirname(fileURLToPath(import.meta.url)), '../dist');
// Org/tài khoản GitHub của hệ (PRODUCT_POLICY 3.10 điểm 1).
const HE = '(?:tsumind-org|tsudev-org|tsudev-tsudev|tsumind-tsudev|tsumind-dev|nguyentrangtinhsu|TsuGameLabs|TsuTmyLINK)'; // TMNC-EXCEPTION: danh sách org cũ để cổng bắt liên kết GitHub tới các tên đó
const GITHUB_HE = new RegExp(`(?:github\\.com|githubusercontent\\.com)(?:\\/|%2f)+(?:(?:repos|orgs|users|sponsors)(?:\\/|%2f)+)?${HE}(?![a-z0-9-])|${HE}\\.github\\.io|['"\\s>(]${HE}\\/[a-z0-9._-]+`, 'i');
const loi = [];
const lienKet = [];
function duyet(thuMuc) {
  for (const e of readdirSync(thuMuc, { withFileTypes: true })) {
    const p = join(thuMuc, e.name);
    if (e.isDirectory()) duyet(p);
    else if (e.isFile() && e.name.endsWith('.html')) kiemTra(p, readFileSync(p, 'utf8'));
  }
}
function kiemTra(tep, html) {
  const ten = tep.slice(dist.length);
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
  if (!/^(.+ - )?Tsu Tmy LINK \| TsuMIND$/.test(title)) loi.push(`${ten}: title sai khuôn: ${title}`);
  if (!html.includes('<meta property="og:site_name" content="TsuMIND">')) loi.push(`${ten}: thiếu og:site_name TsuMIND`);
  if (!html.includes(`<link rel="canonical" href="${SITE}/`)) loi.push(`${ten}: thiếu canonical`);
  const mota = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  const dai = [...mota.replace(/&[a-z#0-9]+;/g, 'x')].length;
  if (dai < 120 || dai > 160) loi.push(`${ten}: description ${dai} ký tự (cần 120-160)`);
  // Script: đúng một thẻ <script src="/theme.js"></script> (không defer/async/module: phải chặn để không nháy màu),
  // nằm trong <head> và trước stylesheet đầu tiên. Script nội tuyến bị CSP chặn im lặng ở production.
  const theScript = [...html.matchAll(/<script(?![^>]*type="application\/ld\+json")[^>]*>/g)].map((m) => m[0]);
  if (theScript.length !== 1 || theScript[0] !== '<script src="/theme.js">') loi.push(`${ten}: script phải đúng một <script src="/theme.js">: ${theScript.join(' ')}`);
  const viTriScript = html.indexOf('<script src="/theme.js">');
  const viTriCss = html.search(/<link[^>]*rel="stylesheet"/);
  if (viTriScript < 0 || viTriScript > html.indexOf('</head>') || (viTriCss >= 0 && viTriScript > viTriCss)) loi.push(`${ten}: theme.js phải nằm trong <head>, trước stylesheet`);
  // Bộ chọn giao diện (phiếu 20261110-05): đúng ba lựa chọn, radiogroup, nằm ở chân trang; mặc định Tối.
  const luaChon = [...html.matchAll(/data-chon-giao-dien="([a-z]+)"/g)].map((m) => m[1]).join(',');
  if (luaChon !== 'light,dark,system') loi.push(`${ten}: bộ chọn giao diện cần đúng light,dark,system: ${luaChon}`);
  const viTriChon = html.indexOf('id="giao-dien"');
  if (viTriChon < html.indexOf('<footer') || !/id="giao-dien" role="radiogroup" aria-label="Giao diện"/.test(html)) loi.push(`${ten}: bộ chọn giao diện phải là radiogroup trong <footer>`);
  if (!/<html lang="vi" data-theme="dark" data-product="tmylink">/.test(html)) loi.push(`${ten}: thẻ html phải có lang="vi" data-theme="dark" (dự phòng khi tắt JS), data-product="tmylink" (lớp bản sắc)`);
  if (/<style[\s>]/.test(html) || / style="/.test(html)) loi.push(`${ten}: có CSS nội tuyến (CSP chặn)`);
  for (const a of html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)) {
    if (!a[0].includes('rel="noopener noreferrer"')) loi.push(`${ten}: thiếu rel noopener noreferrer: ${a[0]}`);
  }
  // Em-dash/en-dash trong phần chữ do trang này viết. Nhật ký thay đổi và giấy phép bên thứ ba sao nguyên văn
  // từ upstream (ngoại lệ đã ghi trong logs/STATE.md) nên được bỏ qua.
  {
    const chu = html.replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<[^>]+>/g, ' ');
    if (/[\u2013\u2014]/.test(chu)) loi.push(`${ten}: có em-dash/en-dash trong chữ hiển thị`);
  }
  // Chỉ tiếng Việt (ADR-0021 bộ quy ước): không hreflang, không trang /en/, không lang="en" trong trang.
  if (/hreflang=/.test(html)) loi.push(`${ten}: còn hreflang (sản phẩm chỉ tiếng Việt)`);
  if (/ lang="en"/.test(html)) loi.push(`${ten}: còn phần tử lang="en"`);
  // JSON-LD: chỉ trang chủ, đúng một khối SoftwareApplication đọc được; không chứa "<" thô (thoát thành \u003c).
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (ten === '/index.html') {
    if (ld.length !== 1) loi.push(`${ten}: cần đúng một JSON-LD, có ${ld.length}`);
    else {
      try {
        const d = JSON.parse(ld[0]);
        if (d['@type'] !== 'SoftwareApplication' || d.name !== 'Tsu Tmy LINK' || d.url !== `${SITE}${ten.replace('index.html', '')}`) loi.push(`${ten}: JSON-LD sai @type/name/url`);
        if (d.image && !existsSync(join(dist, new URL(d.image).pathname))) loi.push(`${ten}: JSON-LD image không có trong dist: ${d.image}`);
      } catch (e) { loi.push(`${ten}: JSON-LD không phải JSON hợp lệ (${e.message})`); }
      if (ld[0].includes('<')) loi.push(`${ten}: JSON-LD có ký tự < chưa thoát`);
    }
  } else if (ld.length) loi.push(`${ten}: JSON-LD chỉ đặt ở trang chủ`);
  // Địa chỉ GitHub của hệ trong HTML đã dựng (PRODUCT_POLICY 3.10 điểm 7a, HD-0220): cổng `check-lien-ket-github.py` quét mã nguồn,
  // bước này bắt cả nội dung động (bản chụp kênh cài, dữ liệu lúc build). Lệnh cài sao chép được trong <pre> (điểm 3) được giữ.
  {
    const ngoaiPre = html.replace(/<pre[\s\S]*?<\/pre>/g, '');
    const gh = ngoaiPre.match(GITHUB_HE);
    if (gh) loi.push(`${ten}: còn địa chỉ GitHub của hệ trên trang (${gh[0].trim()})`);
    for (const a of html.matchAll(/<a [^>]*href="([^"]*)"/g)) if (GITHUB_HE.test(a[1])) loi.push(`${ten}: liên kết bấm được tới GitHub của hệ: ${a[1]}`);
  }
  for (const m of html.matchAll(/(?:href|src|poster)="(\/[^"#?]*)/g)) if (!m[1].startsWith('/tai/')) lienKet.push([ten, m[1]]);
  for (const m of html.matchAll(/srcset="([^"]+)"/g)) for (const p of m[1].split(',')) lienKet.push([ten, p.trim().split(/\s+/)[0]]);
  // og:image phải có thật (PRODUCT_POLICY 5.1: /og-image.png 1200x630)
  if (!html.includes(`<meta property="og:image" content="${SITE}/og-image.png">`)) loi.push(`${ten}: og:image phải là /og-image.png`);
}
duyet(dist);
// CSP của production (public/_headers -> dist/_headers): cho phép script cùng nguồn, không 'unsafe-inline'/'unsafe-eval'
const csp = readFileSync(join(dist, '_headers'), 'utf8').match(/Content-Security-Policy:\s*(.+)/)?.[1] ?? '';
const scriptSrc = csp.split(';').map((x) => x.trim()).find((x) => x.startsWith('script-src ')) ?? '';
if (!scriptSrc.split(/\s+/).includes("'self'")) loi.push(`_headers: CSP thiếu script-src 'self' (theme.js sẽ bị chặn): ${csp}`);
if (/'unsafe-(inline|eval)'/.test(csp)) loi.push(`_headers: CSP không được có 'unsafe-inline'/'unsafe-eval'`);
if (!existsSync(join(dist, 'theme.js'))) loi.push('thiếu dist/theme.js');
if (!existsSync(join(dist, 'og-image.png'))) loi.push('thiếu dist/og-image.png');
for (const [ten, duong] of lienKet) {
  const dich = join(dist, decodeURI(duong));
  if (!existsSync(dich) && !existsSync(join(dich, 'index.html'))) loi.push(`${ten}: liên kết nội bộ gãy: ${duong}`);
}
// security.txt (RFC 9116, phiếu 20261125-SEC2 E4): có mailto security@tsumind.com, Policy trỏ /security/, Expires còn
// >= 30 ngày và không quá 1 năm tính từ lúc build - quá hạn thì dừng build để nhớ gia hạn.
{
  const st = readFileSync(join(dist, '.well-known/security.txt'), 'utf8');
  if (!/^Contact: mailto:security@tsumind\.com$/m.test(st)) loi.push('security.txt: thiếu Contact: mailto:security@tsumind.com');
  if (!/^Policy: https:\/\/tmylink\.tsumind\.com\/bao-mat\/$/m.test(st)) loi.push('security.txt: Policy phải là https://tmylink.tsumind.com/bao-mat/');
  const het = Date.parse(st.match(/^Expires: (\S+)$/m)?.[1] ?? '');
  const conNgay = (het - Date.now()) / 86_400_000;
  if (!(conNgay >= 30 && conNgay <= 366)) loi.push(`security.txt: Expires còn ${Math.round(conNgay)} ngày (cần 30-366)`);
}
// sitemap.xml: mọi trang HTML (trừ 404) có mặt, và mọi <loc> trỏ tới trang có thật - quên thêm trang mới thì dừng build.
{
  const sm = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
  const loc = new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(SITE.length)));
  const trang = [];
  (function gom(thuMuc, tienTo) {
    for (const e of readdirSync(thuMuc, { withFileTypes: true })) {
      if (e.isDirectory()) gom(join(thuMuc, e.name), `${tienTo}${e.name}/`);
      else if (e.name === 'index.html' && tienTo !== '/404/') trang.push(tienTo);
    }
  })(dist, '/');
  for (const t of trang) if (!loc.has(t)) loi.push(`sitemap.xml: thiếu ${t}`);
  for (const l of loc) if (!trang.includes(l)) loi.push(`sitemap.xml: ${l} không có trang`);
}
// /en/* cũ chuyển hướng 301 về trang tiếng Việt (ADR-0021): _redirects phải có và không còn thư mục dist/en/.
{
  const rd = existsSync(join(dist, '_redirects')) ? readFileSync(join(dist, '_redirects'), 'utf8') : '';
  if (!/^\/en\/\* \/ 301$/m.test(rd)) loi.push('_redirects: thiếu dòng "/en/* / 301"');
  // Nút tải /tai/<thẻ>/<tệp> không có tệp trong dist: phải có đúng dòng chuyển tiếp tới tệp Release (HD-0220).
  // GHLINK-MAY: kiểm dòng _redirects chuyển tiếp nút tải tới tệp Release lúc build, không hiển thị
  if (!rd.split('\n').includes('/tai/:the/:tep https://github.com/TsuTmyLINK/tsutmylink/releases/download/:the/:tep 302')) loi.push('_redirects: thiếu dòng chuyển tiếp /tai/:the/:tep');
  if (existsSync(join(dist, 'en'))) loi.push('dist/en/ còn tồn tại (sản phẩm chỉ tiếng Việt)');
}
for (const l of loi) console.error('[check-dist] LỖI', l);
console.log(`[check-dist] ${loi.length} lỗi`);
process.exit(loi.length ? 1 : 0);
