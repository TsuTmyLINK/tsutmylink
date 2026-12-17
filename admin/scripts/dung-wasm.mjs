// Dựng bộ kiểm liên kết của lõi Rust (crates/tmylink-url-wasm) thành WASM cho Worker quản trị (ADR-0019 mục 2.4 điểm 6).
// Kết quả `worker/gen/kiem-url.wasm` không vào git. Cần rustup + target wasm32-unknown-unknown.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const goc = fileURLToPath(new URL('../..', import.meta.url));
execFileSync('cargo', ['build', '--locked', '--release', '-p', 'tmylink-url-wasm', '--target', 'wasm32-unknown-unknown'], { cwd: goc, stdio: 'inherit' });
mkdirSync(`${goc}admin/worker/gen`, { recursive: true });
copyFileSync(`${goc}target/wasm32-unknown-unknown/release/tmylink_url_wasm.wasm`, `${goc}admin/worker/gen/kiem-url.wasm`);
