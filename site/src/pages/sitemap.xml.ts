// sitemap.xml: mọi trang (trừ 404), chỉ tiếng Việt. check-dist.mjs đối chiếu với dist/ - quên trang mới thì dừng build.
import { SITE } from '../lib/noi-dung';

const TRANG = ['/', '/tai-ve/', '/huong-dan/', '/goi-cau-hinh/', '/bao-mat/', '/privacy/', '/terms/', '/nhat-ky/', '/kich-hoat/', '/quan-tri-don-vi/', '/rieng-tu-don-vi/'];

export function GET() {
  const dong = TRANG.map((t) => `  <url>\n    <loc>${SITE}${t}</loc>\n  </url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${dong.join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
