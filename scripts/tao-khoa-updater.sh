#!/usr/bin/env bash
#
# tao-khoa-updater.sh - CHỦ DỰ ÁN chạy MỘT LẦN, trong cửa sổ terminal thật (ADR-0011 mục 5).
#
#   ./scripts/tao-khoa-updater.sh
#   ./scripts/tao-khoa-updater.sh --uy-quyen   # agent chạy, CHỈ khi chủ dự án ủy quyền rõ cho đúng khoá này; không sao lưu
#
# 1. Tạo GitHub Environment `release`: chỉ thẻ `v*`, có người duyệt (mỗi lần ký mô tả gói phải được bấm duyệt).
# 2. Sinh cặp khoá Ed25519 TRONG BỘ NHỚ; khoá riêng đi thẳng vào secret `TMYLINK_UPDATER_KEY` qua stdin - không ghi đĩa, không in.
# 3. (Tuỳ chọn) sao lưu khoá riêng đã mã hoá bằng `age -p`. Không sao lưu: mất secret thì người dùng phải cập nhật tay một lần.
# 4. Ghi khoá CÔNG KHAI vào data/updater/jwks.json; agent ghim tiếp vào integrity/keys.rs rồi mở PR.
#
# Đã có secret thì script DỪNG: không bao giờ tự xoay khoá (bản app đã cài chỉ tin khoá cũ).
set -euo pipefail
set +x
cd "$(dirname "$0")/.."

REPO="TsuTmyLINK/tsutmylink"
MOI_TRUONG="release"
BI_MAT="TMYLINK_UPDATER_KEY"
KID="tmylink-updater-2026"
JWKS="data/updater/jwks.json"
TAI_KHOAN="${TAI_KHOAN:-tsumind-tsudev}"  # TMNC-EXCEPTION: tên tài khoản GitHub thật
NGUOI_DUYET="${NGUOI_DUYET:-nguyentrangtinhsu}"

dung() { echo "DỪNG: $*" >&2; exit 1; }

# Chuỗi xác nhận: bỏ \r (Windows Terminal), khoảng trắng thừa/đặc biệt, chữ thường và dấu tiếng Việt do bộ gõ chèn
# ("tạo khoá" ⇒ "TAO KHOA"). Chỉ là bước chống gõ nhầm, không phải bí mật.
xac_nhan_khop() {
  local x
  x=$(printf '%s' "$1" | tr -d '\r' | iconv -f UTF-8 -t ASCII//TRANSLIT 2>/dev/null | tr '[:lower:]' '[:upper:]' | tr -cs 'A-Z' ' ')
  x="${x# }"; x="${x% }"
  [[ "$x" == "TAO KHOA" ]]
}

UY_QUYEN=0
case "${1:-}" in
  "") ;;
  --uy-quyen) UY_QUYEN=1 ;;
  *) dung "tham số không hiểu: $1" ;;
esac
[[ $UY_QUYEN == 1 || ( -t 0 && -t 1 ) ]] || dung "chạy trong cửa sổ terminal thật (không qua agent, không qua ống)."
for c in gh openssl python3; do command -v "$c" >/dev/null || dung "thiếu lệnh $c"; done
GH_TOKEN="$(gh auth token --user "$TAI_KHOAN")" || dung "gh chưa đăng nhập tài khoản $TAI_KHOAN"
export GH_TOKEN
[[ "$(gh api "repos/$REPO" --jq .permissions.admin)" == true ]] || dung "$TAI_KHOAN không phải admin của $REPO"
grep -q '"keys":\[\]' "$JWKS" || dung "$JWKS đã có khoá - không tạo khoá thứ hai"

if gh api "repos/$REPO/environments/$MOI_TRUONG" >/dev/null 2>&1; then
  co=$(gh secret list --repo "$REPO" --env "$MOI_TRUONG" --json name --jq '.[].name')
  grep -qx "$BI_MAT" <<<"$co" && dung "secret $BI_MAT đã có ở Environment $MOI_TRUONG - không ghi đè"
fi

echo "Sẽ tạo khoá ký cập nhật '$KID' cho $REPO (Environment '$MOI_TRUONG', người duyệt: $NGUOI_DUYET)."
if [[ $UY_QUYEN == 0 ]]; then
  read -r -p "Gõ TAO KHOA (không dấu; nên tắt bộ gõ tiếng Việt) để tiếp tục: " tra_loi
  xac_nhan_khop "$tra_loi" || { printf 'Đã nhận: %q\n' "$tra_loi" >&2; dung "không tạo gì (chuỗi xác nhận không khớp)"; }
fi

id=$(gh api "users/$NGUOI_DUYET" --jq .id)
printf '{"wait_timer":0,"prevent_self_review":true,"reviewers":[{"type":"User","id":%s}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' "$id" \
  | gh api -X PUT "repos/$REPO/environments/$MOI_TRUONG" --input - >/dev/null
chinh_sach="repos/$REPO/environments/$MOI_TRUONG/deployment-branch-policies"
if ! gh api "$chinh_sach" --jq '.branch_policies[]|select(.type=="tag").name' | grep -qxF 'v*'; then
  gh api -X POST "$chinh_sach" -f name='v*' -f type=tag >/dev/null
fi

khoa="$(openssl genpkey -algorithm ED25519)"
trap 'unset khoa' EXIT
x="$(printf '%s\n' "$khoa" | openssl pkey -in /dev/stdin -pubout -outform DER | tail -c 32 | base64 -w0 | tr '+/' '-_' | tr -d '=')"
[[ ${#x} -eq 43 ]] || dung "khoá công khai sai độ dài"

if [[ $UY_QUYEN == 1 ]]; then
  echo "(Chạy theo ủy quyền - không sao lưu: mật khẩu sao lưu chỉ chủ dự án được biết.)"
elif command -v age >/dev/null; then
  read -r -p "Sao lưu khoá riêng, mã hoá bằng mật khẩu (age -p)? [c/K] " sl
  if [[ "$sl" == [cC] ]]; then
    read -r -p "Đường dẫn tệp .age (NGOÀI repo, nên là ổ rời): " tep
    [[ "$tep" == /*.age && ! -e "$tep" && "$tep" != "$PWD"/* ]] || dung "cần đường dẫn tuyệt đối, đuôi .age, chưa tồn tại, ngoài repo"
    (umask 077; printf '%s\n' "$khoa" | age -p -o "$tep")
    echo "Đã sao lưu: $tep"
  fi
else
  echo "(Không có lệnh age - bỏ qua sao lưu.)"
fi

printf '%s\n' "$khoa" | gh secret set "$BI_MAT" --repo "$REPO" --env "$MOI_TRUONG"
unset khoa

printf '{"keys":[{"kty":"OKP","crv":"Ed25519","x":"%s","use":"sig","alg":"EdDSA","kid":"%s"}]}\n' "$x" "$KID" > "$JWKS"
echo
echo "XONG. Khoá CÔNG KHAI (không bí mật) đã ghi vào $JWKS:"
echo "  $KID  $x"
echo "Báo agent: \"đã tạo khoá updater\" để ghim vào app và mở PR."
