#!/usr/bin/env bash
# Chạy API đơn vị trên MÁY NÀY (wrangler dev --local, cấu hình staging) cho test đồng bộ hai thiết bị của `tmylink-sync`
# (TT3 mốc B). Dữ liệu ở thư mục tạm riêng mỗi lần chạy, xoá khi thoát. KHÔNG nối tài nguyên Cloudflare thật nào.
# `KHOA_THU` là giá trị GIẢ rõ ràng (chỉ mở đường /thu/* của máy local), không phải secret staging.
#   server/scripts/chay-cuc-bo.sh [cổng=8787]
set -euo pipefail
cd "$(dirname "$0")/.."
cong="${1:-8787}"
thu_muc="$(mktemp -d)"
trap 'rm -rf "$thu_muc"' EXIT
npx wrangler d1 migrations apply tsutmylink-api-thu --local --env staging --persist-to "$thu_muc" >/dev/null
exec_env=(npx wrangler dev --env staging --local --ip 127.0.0.1 --port "$cong" --persist-to "$thu_muc"
  --var "KHOA_THU:test-khoa-thu-cuc-bo-khong-phai-bi-mat-0000")
"${exec_env[@]}"
