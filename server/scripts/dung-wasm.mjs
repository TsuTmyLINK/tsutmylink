// Dựng bộ kiểm tệp của lõi Rust (crates/tmylink-attachment-wasm) thành WASM cho Worker API (ADR-0017, TT6).
// Kết quả `src/gen/kiem-tep.wasm` không vào git. Cần rustup + target wasm32-unknown-unknown.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('../..', import.meta.url));
// Trần bộ nhớ 48 MiB: một vùng tệp 30 MiB + phần làm việc; vượt là lỗi của bộ kiểm, không được ăn hết 128 MB của Durable Object.
// `zip` kéo `getrandom` (chỉ dùng khi GHI tệp zip - bộ kiểm chỉ đọc). Backend "unsupported": không cần hàm nào của môi trường JavaScript.
const env = { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} --cfg getrandom_backend="unsupported" -C link-arg=--max-memory=${String(48 * 1024 * 1024)}`.trim() };
execFileSync('cargo', ['build', '--locked', '--release', '-p', 'tmylink-attachment-wasm', '--target', 'wasm32-unknown-unknown'], { cwd: goc, stdio: 'inherit', env });
const wasm = readFileSync(`${goc}target/wasm32-unknown-unknown/release/tmylink_attachment_wasm.wasm`);
const nhap = WebAssembly.Module.imports(new WebAssembly.Module(wasm));
if (nhap.length > 0) throw new Error(`WASM còn đòi ${String(nhap.length)} hàm ngoài (vd. ${nhap[0].module}.${nhap[0].name}) - một thư viện con vừa kéo thêm phụ thuộc.`);
mkdirSync(`${goc}server/src/gen`, { recursive: true });
writeFileSync(`${goc}server/src/gen/kiem-tep.wasm`, wasm);
// CI: job deploy dựng lại và phải ra ĐÚNG tệp đã qua test ở job kiểm (biến KIEM_TEP_SHA256).
const bam = createHash('sha256').update(wasm).digest('hex');
console.log(`kiem-tep.wasm sha256 ${bam}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `kiem_tep=${bam}\n`);
if (process.env.KIEM_TEP_SHA256 !== undefined && process.env.KIEM_TEP_SHA256 !== bam) throw new Error('WASM dựng lại khác bản đã qua test ở job kiểm.');
