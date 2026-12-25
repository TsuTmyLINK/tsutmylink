#!/usr/bin/env bash
# Chạy API đơn vị trên MÁY NÀY (wrangler dev --local, cấu hình staging) cho test đồng bộ hai thiết bị của `tmylink-sync`
# (TT3 mốc B). Dữ liệu ở thư mục tạm riêng mỗi lần chạy, xoá khi thoát. KHÔNG nối tài nguyên Cloudflare thật nào.
# `KHOA_THU` là giá trị GIẢ rõ ràng (chỉ mở đường /thu/* của máy local), không phải secret staging.
#   server/scripts/chay-cuc-bo.sh [cổng=8787]
set -euo pipefail
cd "$(dirname "$0")/.."
cong="${1:-8787}"
[ -f src/gen/kiem-tep.wasm ] || { echo "Thiếu src/gen/kiem-tep.wasm - chạy: npm run build:wasm" >&2; exit 1; }
thu_muc="$(mktemp -d)"
trap 'rm -rf "$thu_muc"' EXIT
npx wrangler d1 migrations apply tsutmylink-api-thu --local --env staging --persist-to "$thu_muc" >/dev/null
exec_env=(npx wrangler dev --env staging --local --ip 127.0.0.1 --port "$cong" --inspector-port "$((cong + 1000))" --persist-to "$thu_muc"
  --var "KHOA_THU:test-khoa-thu-cuc-bo-khong-phai-bi-mat-0000"
  --var "KEK_TEP:1:$(printf "test-kek-gia-khong-phai-bi-mat00" | base64)")
# BO_TRAN_NGAY=1: bỏ trần lệnh theo ngày (tải thử `tai-thu.mjs`).
[ "${BO_TRAN_NGAY:-}" = 1 ] && exec_env+=(--var "BO_TRAN_NGAY:1")
"${exec_env[@]}"
