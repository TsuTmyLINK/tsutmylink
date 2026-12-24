#!/usr/bin/env bash
# Chạy từng bài trong `crates/tmylink-sync/tests/hai_thiet_bi.rs` với một máy chủ local MỚI (chay-cuc-bo.sh).
# Vì sao không dùng chung: máy chủ chỉ cho 10 lần kích hoạt/15 phút mỗi IP (server/src/phien.ts), gộp các bài là chạm trần. Rào chắn đó giữ
# nguyên cả ở môi trường thử; dữ liệu mới thì bộ đếm cũng mới.
#   server/scripts/thu-nhieu-thiet-bi.sh [cổng=8787] [tên bài...]   (không ghi tên ⇒ mọi bài; chạy song song thì mỗi lần một cổng)
set -euo pipefail
cd "$(dirname "$0")/../.."
cong="${1:-8787}"
goc="http://127.0.0.1:$cong"
log="$(mktemp)"
pid=""
tat() {
  if [ -n "$pid" ]; then
    kill -- "-$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    # workerd thoát sau vỏ một nhịp: chờ cả nhóm hết để cổng được nhả.
    for _ in $(seq 1 40); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.25; done
    kill -9 -- "-$pid" 2>/dev/null || true
    pid=""
  fi
}
trap 'tat; rm -f "$log" "$log.kq"' EXIT
len() { curl -fsS "$goc/v1/suc-khoe" 2>/dev/null | grep -q '"moi_truong":"staging"'; }
thu=(cargo test -p tmylink-sync --test hai_thiet_bi --locked)

"${thu[@]}" --no-run
bai=("${@:2}")
[ "${#bai[@]}" -gt 0 ] || mapfile -t bai < <("${thu[@]}" -- --list 2>/dev/null | sed -n 's/: test$//p')
[ "${#bai[@]}" -gt 0 ] || { echo "Không thấy bài test nào." >&2; exit 1; }
for b in "${bai[@]}"; do
  ! len || { echo "Cổng $cong đang có máy chủ khác." >&2; exit 1; }
  # Nhóm tiến trình riêng: tắt được cả wrangler và workerd.
  setsid server/scripts/chay-cuc-bo.sh "$cong" >"$log" 2>&1 &
  pid=$!
  for _ in $(seq 1 90); do
    len && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 2
  done
  len || { echo "Máy chủ local không lên." >&2; tail -50 "$log"; exit 1; }
  # `--exact` với tên sai chạy 0 bài mà vẫn "ok" ⇒ đòi đúng 1 bài đạt.
  if ! TMYLINK_API_GOC="$goc" "${thu[@]}" -- --nocapture --exact "$b" | tee "$log.kq" || ! grep -q '^test result: ok. 1 passed' "$log.kq"; then
    echo "--- Nhật ký máy chủ local ($b) ---"
    tail -200 "$log"
    exit 1
  fi
  tat
done
echo "ĐẠT ${#bai[@]} bài."
