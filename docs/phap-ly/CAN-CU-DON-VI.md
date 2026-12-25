# Căn cứ pháp lý của chế độ Đơn vị (việc O6)

> **Bản nháp 25/12/2026. Không phải tư vấn pháp lý.** Điều khoản dưới đây đọc từ bản đăng lại trên các trang ở mục 5,
> chưa đối chiếu bản ký số trên Công báo. Trước khi ký hoặc nộp hồ sơ: đối chiếu bản gốc và nên hỏi người có chuyên môn luật.
> Áp cho **chế độ Đơn vị** (dữ liệu trên máy chủ, ADR-0022). Chế độ Trên máy: xem `docs/security/phap-ly.md`.

## 1. Kết luận ngắn

Chưa đưa dữ liệu thật của đơn vị nào lên máy chủ. Ba điểm dưới đây là rủi ro đã biết; chủ dự án đã chọn cách vận hành A (mục 3):

1. **Nơi lưu.** Luật An ninh mạng buộc doanh nghiệp cung cấp dịch vụ trên mạng lưu dữ liệu người dùng tại Việt Nam. Máy chủ hiện ở Cloudflare,
   không cam kết nằm trong Việt Nam.
2. **Dịch vụ có điều kiện.** Vận hành phần mềm để xử lý dữ liệu cá nhân thay cho đơn vị nằm trong danh mục "dịch vụ xử lý dữ liệu cá nhân". Nếu bị
   coi là *kinh doanh* thì cần giấy chứng nhận do Bộ Công an cấp và tối thiểu 3 nhân sự đủ điều kiện.
3. **Cấp độ.** Đề xuất cấp độ 2 theo Nghị định 331/2026 (không còn theo Nghị định 85/2016); có thể thành cấp độ 3 nếu điểm 2 bị áp.

## 2. Căn cứ và cách áp vào hệ này

| Căn cứ | Nội dung | Áp vào Tsu Tmy LINK |
| --- | --- | --- |
| Luật An ninh mạng 116/2025/QH15, Điều 25 khoản 3 | *Doanh nghiệp* trong và ngoài nước cung cấp dịch vụ trên mạng tại Việt Nam, có xử lý dữ liệu cá nhân hoặc dữ liệu do người dùng tạo ra, phải lưu dữ liệu đó tại Việt Nam trong thời gian Chính phủ quy định | **Chưa rõ, rủi ro cao.** Chủ thể là "doanh nghiệp", còn TsuMIND là cá nhân và không thu tiền; phải hỏi, không tự kết luận là được miễn. Nghị định hướng dẫn khoản này: **cần xác minh** (chưa đọc được toàn văn Nghị định 333/2026) |
| Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, Điều 37 khoản 2 | Bên xử lý chỉ được nhận dữ liệu **sau khi** có thoả thuận với bên kiểm soát | Ký thoả thuận theo `MAU-THOA-THUAN-XU-LY-DU-LIEU.md` trước khi cấp mã kích hoạt đầu tiên |
| Luật 91/2025, Điều 20; Nghị định 356/2025, Điều 17-18 | Lưu trên máy chủ ngoài Việt Nam hoặc trên đám mây của nhà cung cấp nước ngoài là chuyển dữ liệu xuyên biên giới: lập hồ sơ (Mẫu 09), nộp trong 60 ngày | Có áp dụng. Luật miễn cho việc chuyển của "cơ quan nhà nước có thẩm quyền" và cho cơ quan lưu dữ liệu **người lao động của mình** trên đám mây. Miễn trừ thứ hai không phủ tên công dân trong trích yếu; TsuMIND có được hưởng theo đơn vị hay không: **cần xác minh** |
| Luật 91/2025, Điều 21; Nghị định 356/2025, Điều 19 | Hồ sơ đánh giá tác động xử lý (Mẫu 10), nộp trong 60 ngày. Cơ quan nhà nước có thẩm quyền không phải làm (khoản 6). Bên xử lý lập và giữ hồ sơ theo thoả thuận với bên kiểm soát | Đầu vào ở `TAI-LIEU-KY-THUAT-HO-SO.md`. Miễn trừ cho hộ kinh doanh và doanh nghiệp siêu nhỏ (Điều 38) **không** áp khi kinh doanh dịch vụ xử lý dữ liệu, trực tiếp xử lý dữ liệu nhạy cảm, hoặc đã xử lý từ 100 nghìn người trở lên |
| Nghị định 356/2025, Điều 21 khoản 1, Điều 22 | Cung cấp và vận hành phần mềm tự động để thay mặt bên kiểm soát xử lý dữ liệu là dịch vụ xử lý dữ liệu cá nhân. Tổ chức kinh doanh dịch vụ này phải thành lập theo pháp luật Việt Nam, có ít nhất 3 nhân sự đủ điều kiện, đạt hồ sơ đánh giá tác động | TsuMIND không thu tiền nên có lập luận là không "kinh doanh", nhưng nghị định không định nghĩa chữ này. **Cần xác minh** với cơ quan chuyên trách |
| Nghị định 331/2026/NĐ-CP (hiệu lực 19/08/2026), Điều 12 khoản 1 | Cấp độ 2: phục vụ hoạt động nội bộ của cơ quan, có xử lý thông tin riêng, thông tin cá nhân của người sử dụng, không có bí mật nhà nước | Đúng mô tả của hệ này: đề xuất **cấp độ 2** |
| Nghị định 331/2026, Điều 13 khoản 2 | Cấp độ 3 nếu phục vụ người dân, doanh nghiệp bằng dịch vụ trực tuyến thuộc ngành nghề có điều kiện, hoặc giải quyết thủ tục hành chính | Hệ chỉ theo dõi văn bản nội bộ, không giải quyết thủ tục hành chính. Nếu điểm 2 mục 1 bị áp thì phải xét lại |
| Nghị định 331/2026, Điều 39 khoản 1 | Hệ đang xây dựng trước 01/07/2026 được phê duyệt theo Nghị định 85/2016 trong 6 tháng từ 01/07/2026 | Hệ này bắt đầu 12/2026 nên dùng thẳng Nghị định 331/2026 |
| Luật 91/2025, Điều 23; Nghị định 356/2025, Điều 28 | Báo vi phạm chậm nhất 72 giờ (Mẫu 08) | Thoả thuận buộc TsuMIND báo đơn vị trong 24 giờ để đơn vị kịp hạn |
| Luật Bảo vệ bí mật nhà nước | Không đưa văn bản mật lên hệ thống | Chặn theo dấu hiệu ở app và máy chủ (T60); không phát hiện được nội dung bên trong tệp |

## 3. Các cách vận hành để chủ dự án chọn

| Cách | Ai giữ dữ liệu | Điểm 1 (nơi lưu) | Điểm 2 (có điều kiện) | Chi phí |
| --- | --- | --- | --- | --- |
| A. TsuMIND vận hành trên Cloudflare (thiết kế hiện tại) | TsuMIND là bên xử lý | Vướng, chờ xác minh | Vướng, chờ xác minh | 0 đồng |
| B. Đơn vị tự vận hành trên tài khoản Cloudflare của đơn vị | Đơn vị; TsuMIND chỉ phát hành phần mềm | Vẫn không cam kết trong Việt Nam, đơn vị tự quyết | Không còn: TsuMIND không xử lý dữ liệu | 0 đồng; đơn vị cần người quản trị |
| C. Đơn vị hoặc cấp trên đặt máy chủ trong nước | Đơn vị | Đạt | Không còn | Máy chủ do đơn vị chịu; phải làm thêm bản chạy ngoài Cloudflare (ADR-0022 mục 2.2 "Dời được") |
| D. Giữ như hiện nay: máy chủ thử chỉ có dữ liệu giả; người dùng thật dùng chế độ Trên máy | Người dùng | Không phát sinh | Không phát sinh | 0 đồng |

**Chủ dự án chọn A ngày 25/12/2026**: TsuMIND vận hành trên Cloudflare; dữ liệu thật chỉ lên khi máy chủ production đã dựng xong và đủ các dòng ở cuối `MAU-THOA-THUAN-XU-LY-DU-LIEU.md`. Điểm 1 và 2 vẫn là rủi ro đã biết;
hướng B hoặc C là đường lui. Mỗi đơn vị một kho riêng
nên tách được từng đơn vị; app sẽ cần cho phép đổi địa chỉ máy chủ (hiện ghim cố định).

## 4. Câu hỏi còn để ngỏ (không gửi)

> Chủ dự án quyết 25/12/2026: không gửi. Giữ làm ghi chú khi chọn cách vận hành ở mục 3.

Nơi trả lời được: cơ quan chuyên trách bảo vệ dữ liệu cá nhân (Bộ Công an hoặc Công an cấp tỉnh) và đơn vị chuyên trách an ninh mạng của cấp trên đơn vị thí điểm:

1. Cá nhân cung cấp miễn phí, theo thoả thuận, hệ thống theo dõi văn bản cho một xã có phải là "kinh doanh dịch vụ xử lý dữ liệu cá nhân" không?
2. Dữ liệu theo dõi văn bản không mật của xã có được lưu trên đám mây của nhà cung cấp nước ngoài không? Nếu được thì cần thủ tục gì?
3. Miễn trừ hồ sơ của cơ quan nhà nước (Luật 91/2025, Điều 20 khoản 6 và Điều 21 khoản 6) có phủ bên xử lý làm theo thoả thuận với cơ quan đó không?
4. Hệ này xếp cấp độ 2 theo Điều 12 khoản 1 Nghị định 331/2026 có đúng không, ai thẩm định và phê duyệt?

## 5. Nguồn đã đọc 25/12/2026

- Luật 116/2025: <https://hethongphapluat.com/luat-an-ninh-mang-2025/dieu-25>, <https://hethongphapluat.com/luat-an-ninh-mang-2025/dieu-44>
- Luật 91/2025: <https://hethongphapluat.com/luat-bao-ve-du-lieu-ca-nhan-2025/dieu-20> và các điều 21, 37, 38 cùng trang
- Nghị định 356/2025: <https://ketoananpha.vn/nghi-dinh-356-2025-nd-cp>
- Nghị định 331/2026: <https://luatminhnguyen.com.vn/nghi-dinh-so-331-2026-nd-cp/>
- Bàn về chữ "kinh doanh": <https://thesaigontimes.vn/saigontimes/khi-dich-vu-xu-ly-du-lieu-ca-nhan-tro-thanh-nganh-nghe-kinh-doanh-co-dieu-kien/>
- Điều 23 Luật 91/2025 và Điều 28 Nghị định 356/2025: theo bộ quy ước `LEGAL_COMPLIANCE.md` mục 4.1, không đọc lại
- Theo dõi thêm: Luật An ninh dữ liệu 39/2026/QH16, theo kết quả tìm kiếm có hiệu lực 01/07/2027 (**cần xác minh**)
