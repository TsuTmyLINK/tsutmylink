// Worker ký Danh bạ (ADR-0019 mục 2.4): giữ khoá ký, KHÔNG route công khai, chỉ Worker quản trị gọi qua service binding.
// PR3a: khung đóng-khi-lỗi. Logic đọc D1 + đối chiếu duyệt + ký + ghi R2 vào ở PR3b; tới đó mọi lời gọi bị từ chối.
export interface EnvKy {
  // Secret `KHOA_KY`: PKCS8 Ed25519, base64. Nạp qua stdin `wrangler secret put`, không bao giờ in ra.
  KHOA_KY?: string;
}

export default {
  fetch(): Response {
    return new Response(JSON.stringify({ loi: 'chua-bat' }), { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  },
};
