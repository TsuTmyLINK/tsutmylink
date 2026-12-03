// Sinh video demo cho website từ khung hình do apps/tmylink/test/website_shots_test.dart quay (10 khung/giây, kèm
// cues.json): WebM AV1 (libsvtav1) + MP4 H.264 High (libx264, faststart) + phụ đề WebVTT, vào public/video/<vi|en>/.
// Cần ffmpeg có libsvtav1 + libx264 trên máy (chạy tay, kết quả commit):
//   node scripts/tao-video.mjs <thư mục gốc chứa video/<vi|en>/<tên>/f0000.png>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const goc = process.argv[2];
if (!goc) { console.error('Dùng: node scripts/tao-video.mjs <thư mục gốc>'); process.exit(2); }
const pub = join(dirname(fileURLToPath(import.meta.url)), '../public/video');
const gio = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
for (const lang of ['vi', 'en']) {
  const thuMuc = join(goc, 'video', lang);
  mkdirSync(join(pub, lang), { recursive: true });
  for (const ten of readdirSync(thuMuc).sort()) {
    const nguon = join(thuMuc, ten);
    const { fps, cues } = JSON.parse(readFileSync(join(nguon, 'cues.json'), 'utf8'));
    const vao = ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', join(nguon, 'f%04d.png')];
    const ra = join(pub, lang, ten);
    execFileSync('ffmpeg', [...vao, '-c:v', 'libsvtav1', '-preset', '6', '-crf', '40', '-pix_fmt', 'yuv420p', '-g', '50', '-an', `${ra}.webm`]);
    execFileSync('ffmpeg', [...vao, '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-profile:v', 'high', '-level', '4.0',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${ra}.mp4`]);
    const vtt = ['WEBVTT', '', ...cues.flatMap((c, i) => [String(i + 1), `${gio(c.from / fps)} --> ${gio(c.to / fps)}`, c.text, ''])];
    writeFileSync(`${ra}.vtt`, vtt.join('\n'));
    console.log(`[video] ${lang}/${ten}: ${cues.length} phụ đề`);
  }
}
