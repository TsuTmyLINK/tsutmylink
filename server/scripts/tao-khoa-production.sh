#!/usr/bin/env bash
# CHỦ DỰ ÁN chạy MỘT LẦN trên máy của mình: sinh hai khoá của máy chủ đơn vị production (runbook API-HA-TANG mục 2 điểm 4, 8).
#   AGE_DANH_TINH  khoá riêng giải mã bản sao lưu - mất là không khôi phục được.
#   KEK_TEP        khoá chủ của tệp đính kèm      - mất là mất mọi tệp.
# Ghi vào một tệp KEY=VALUE quyền 600, KHÔNG in giá trị; chỉ in khoá CÔNG KHAI sao lưu. Đã có tệp ⇒ từ chối, không bao giờ ghi đè.
set -euo pipefail
umask 077

THU_MUC="$HOME/.config/tsumind"
TEP="$THU_MUC/tsutmylink-api-production.env"

for c in age-keygen openssl; do command -v "$c" >/dev/null || { echo "LỖI: thiếu $c" >&2; exit 2; }; done
[ ! -e "$TEP" ] || { echo "LỖI: đã có $TEP - không ghi đè. Đang dùng thì giữ nguyên." >&2; exit 3; }
mkdir -p "$THU_MUC"

TAM="$(mktemp "$THU_MUC/.tao-khoa.XXXXXX")"
trap 'rm -f "$TAM"' EXIT
RIENG="$(age-keygen 2>/dev/null | grep '^AGE-SECRET-KEY-1')"
CONG_KHAI="$(printf '%s\n' "$RIENG" | age-keygen -y)"
KEK="$(openssl rand -base64 32)"
# Kiểm khuôn TRƯỚC khi ghi: cất một khoá rỗng hay cụt thì tới lúc dùng mới biết.
KHUON_RIENG='^AGE-SECRET-KEY-1[0-9A-Z]{58}$'
KHUON_CONG_KHAI='^age1[0-9a-z]{58}$'
KHUON_KEK='^[A-Za-z0-9+/]{43}=$'
[[ "$RIENG" =~ $KHUON_RIENG && "$CONG_KHAI" =~ $KHUON_CONG_KHAI && "$KEK" =~ $KHUON_KEK ]] || { echo "LỖI: khoá sinh ra không đúng khuôn, chưa ghi gì" >&2; exit 4; }
printf 'AGE_DANH_TINH=%s\nKEK_TEP=1:%s\n' "$RIENG" "$KEK" >"$TAM"
# `ln` thất bại khi tệp đích đã có: hai lần chạy cùng lúc không đè nhau.
ln "$TAM" "$TEP"

echo "Đã ghi hai khoá vào $TEP (quyền 600)."
echo "Khoá công khai sao lưu (đưa cho agent, không phải bí mật): $CONG_KHAI"
echo "VIỆC BẮT BUỘC: chép tệp này sang một nơi ngoại tuyến (USB cất riêng) và kho mật khẩu TRƯỚC khi có dữ liệu thật."
