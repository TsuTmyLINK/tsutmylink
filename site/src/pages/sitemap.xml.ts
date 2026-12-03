// sitemap.xml: mọi trang (trừ 404), kèm cặp hreflang vi/en. check-dist.mjs đối chiếu với dist/ - quên trang mới thì dừng build.
import { CAP_DICH, SITE } from '../lib/noi-dung';

const TRANG = ['/', '/tai-ve/', '/huong-dan/', '/goi-cau-hinh/', '/bao-mat/', '/privacy/', '/terms/', '/nhat-ky/',
  '/en/', '/en/download/', '/en/privacy/', '/en/terms/'];

export function GET() {
  const dao = Object.fromEntries(Object.entries(CAP_DICH).map(([vi, en]) => [en, vi]));
  const dong = TRANG.map((t) => {
    const vi = CAP_DICH[t] ? t : dao[t];
    const en = CAP_DICH[t] ?? (dao[t] ? t : undefined);
    const alt = vi && en
      ? `\n    <xhtml:link rel="alternate" hreflang="vi" href="${SITE}${vi}"/>\n    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/>`
      : '';
    return `  <url>\n    <loc>${SITE}${t}</loc>${alt}\n  </url>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${dong.join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
