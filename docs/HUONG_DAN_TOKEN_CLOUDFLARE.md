# Hướng dẫn token Cloudflare cho Tsu Tmy LINK (O3, phục vụ P10)

> Chuẩn: tsumind-standards ADR-0003 (token theo tài khoản × nhóm quyền) + `SECURITY_BASELINE.md` mục 12. Tài liệu này chỉ
> chứa tên, quyền, nơi cất - **không bao giờ** chứa giá trị token.

## 1. Đã có sẵn - không cần tạo thêm

| Tệp / nơi cất | Tầng | Quyền | Agent repo này dùng để |
| --- | --- | --- | --- |
| `~/.config/tsumind/cloudflare-tsumind-pages.env` | 1 (máy agent) | Account · Cloudflare Pages · Edit | tạo dự án Pages `tsutmylink`, deploy thử, `--kiem` |
| `~/.config/tsumind/cloudflare.env` | hạ tầng | Zone DNS/Rulesets/Access | **chỉ phiên điều phối**: bản ghi DNS `tmylink.tsumind.com` |

Repo đã có Environment `production` (chỉ nhánh `main` được deploy) và secret `CLOUDFLARE_ACCOUNT_ID` (agent đặt 02/12/2026).
Token tầng 1 Pages đã kiểm 02/12/2026: `active`, hết hạn 02/03/2027 (đã ghi sổ hạn máy).

## 2. Cần chủ dự án tạo: token CI tầng 0 (khoảng 3 phút, gia hạn mỗi 30 ngày)

1. Mở `https://dash.cloudflare.com` → chọn tài khoản **TsuMIND** → **Manage Account** → **Account API Tokens**
   (KHÔNG dùng "My Profile → API Tokens": token đó gắn với người, không gắn tài khoản).
2. **Create Token** → **Create Custom Token** → **Get started**.
3. **Token name**: `ci-tsutmylink-pages-production`.
4. **Permissions** - đúng một dòng: `Account` · `Cloudflare Pages` · `Edit`. Không thêm DNS, Workers, Zone.
5. **Account Resources**: `Include` · tài khoản TsuMIND.
6. **Client IP Address Filtering**: để trống (IP runner GitHub thay đổi liên tục).
7. **TTL**: Start = hôm nay, End = **tối đa 30 ngày** sau (token ghi production).
8. **Continue to summary** → soát lại chỉ có "Cloudflare Pages: Edit" → **Create Token**.
9. Token chỉ hiện **một lần**. KHÔNG dán vào chat, tệp, ghi chú. Trong Claude Code gõ:

   ```text
   ! gh secret set CLOUDFLARE_API_TOKEN --env production -R TsuTmyLINK/tsutmylink
   ```

   Lệnh hỏi "Paste your secret" và **không hiện** chữ khi dán → dán → Enter. Đóng trang Cloudflare.
10. Báo agent "đã đặt token CI". Agent tự làm phần còn lại: chạy workflow **Kiểm token Cloudflare CI**
    (`cloudflare-verify.yml`, chỉ in hợp lệ/trạng thái/ngày hết hạn), ghi sổ hạn `so-han.py them ...` + lịch `.ics` (hook nhắc
    trước 14 ngày), dùng token trong workflow deploy P10. Bạn cũng có thể tự chạy: tab **Actions** → **Kiểm token Cloudflare CI**
    → **Run workflow** (nhánh `main`).

**Gia hạn mỗi 30 ngày**: Account API Tokens → token → **Roll** (hoặc tạo token mới như trên) → chạy lại bước 9 → xoá token cũ.
Không gia hạn sớm hơn ngày hook nhắc.

## 3. Vì sao KHÔNG tạo "token để agent tự làm mọi thứ"

- Token có quyền **API Tokens: Edit** (tự đúc token) hoặc quyền rộng cả tài khoản: một lần lộ trên máy đang chạy nhiều phiên
  agent song song là mất toàn bộ tài khoản Cloudflare (DNS, Pages, Workers của mọi sản phẩm). ADR-0003 + mục 12.4 cấm; quy tắc
  máy: agent **không** tự tạo/xoay token nền tảng.
- Không cần: với token tầng 1 có sẵn và token CI ở mục 2, agent tự làm được toàn bộ P10 (tạo dự án, deploy qua CI khi gộp
  `main`, kiểm trang). Việc tay của chủ dự án chỉ còn tạo/gia hạn một token mỗi tháng.
- Bản ghi DNS `tmylink.tsumind.com` (một lần): agent repo này lập phiếu, phiên điều phối thêm bằng token hạ tầng.

## 4. Việc nên làm thêm (không gấp)

- Tệp tầng 1 `cloudflare-tsumind-pages.env` đang ghi hạn `khong-ro` trong sổ hạn: mở token đó trên Cloudflare, đặt TTL (≤ 90
  ngày, hoặc ≤ 30 ngày nếu dùng deploy production), rồi báo agent ghi lại sổ hạn.
