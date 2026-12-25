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
  RL_IP_PHIEN: RateLimit;
  RL_LENH: RateLimit;
  RL_TAI_KHOAN: RateLimit;
  RL_DON_VI: RateLimit;
  RL_KEO: RateLimit;
  MOI_TRUONG: 'production' | 'staging';
  TEN_MIEN: string;
  SAO_LUU_NGUOI_NHAN: string;
  KHOA_THU?: string;
  // Chỉ `chay-cuc-bo.sh` đặt (tải thử 20.000 văn bản trên máy); `kiem-cau-hinh.mjs` cấm khai trong wrangler.jsonc.
  BO_TRAN_NGAY?: string;
  // Secret: khoá chủ bọc DEK từng đơn vị (khoa-du-lieu.ts). Thiếu ⇒ tệp trả `tam_ngung`, phần còn lại vẫn chạy.
  KEK_TEP?: string;
}

// Bỏ trần lệnh theo ngày khi tải thử ở máy phát triển; production không bao giờ (đòi cả môi trường thử).
export function boTranNgay(env: Env): boolean {
  return env.MOI_TRUONG === 'staging' && env.BO_TRAN_NGAY === '1';
}
