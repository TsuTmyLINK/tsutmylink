// Dựng bộ kiểm tệp của lõi Rust (crates/tmylink-attachment-wasm) thành WASM cho Worker API (ADR-0017, TT6).
// Kết quả `src/gen/kiem-tep.wasm` không vào git. Cần rustup + target wasm32-unknown-unknown.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('../..', import.meta.url));
// `zip` kéo `getrandom` (chỉ dùng khi GHI tệp zip - bộ kiểm chỉ đọc). Backend "unsupported": không cần hàm nào của môi trường JavaScript.
const env = { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} --cfg getrandom_backend="unsupported"`.trim() };
execFileSync('cargo', ['build', '--locked', '--release', '-p', 'tmylink-attachment-wasm', '--target', 'wasm32-unknown-unknown'], { cwd: goc, stdio: 'inherit', env });
const wasm = readFileSync(`${goc}target/wasm32-unknown-unknown/release/tmylink_attachment_wasm.wasm`);
const nhap = WebAssembly.Module.imports(new WebAssembly.Module(wasm));
if (nhap.length > 0) throw new Error(`WASM còn đòi ${String(nhap.length)} hàm ngoài (vd. ${nhap[0].module}.${nhap[0].name}) - một thư viện con vừa kéo thêm phụ thuộc.`);
mkdirSync(`${goc}server/src/gen`, { recursive: true });
writeFileSync(`${goc}server/src/gen/kiem-tep.wasm`, wasm);
