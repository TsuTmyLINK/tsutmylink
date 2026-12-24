// Binding của Worker API (wrangler.jsonc). `KHOA_THU` là secret, CHỈ đặt ở staging (wrangler secret put --env staging).
import type { DonVi } from './don-vi';
import type { XuLyTep } from './xu-ly-tep';

export interface Env {
  DON_VI: DurableObjectNamespace<DonVi>;
  XU_LY_TEP: DurableObjectNamespace<XuLyTep>;
  DB: D1Database;
  SAO_LUU: R2Bucket;
  // Tệp đính kèm, đã mã hoá lớp ứng dụng (ma-hoa-tep.ts).
  TEP: R2Bucket;
  RL_IP: RateLimit;
  RL_LENH: RateLimit;
  RL_TAI_KHOAN: RateLimit;
  RL_DON_VI: RateLimit;
  RL_KEO: RateLimit;
  MOI_TRUONG: 'production' | 'staging';
  TEN_MIEN: string;
  SAO_LUU_NGUOI_NHAN: string;
  KHOA_THU?: string;
  // Secret: khoá chủ bọc DEK từng đơn vị (khoa-du-lieu.ts). Thiếu ⇒ tệp trả `tam_ngung`, phần còn lại vẫn chạy.
  KEK_TEP?: string;
}
