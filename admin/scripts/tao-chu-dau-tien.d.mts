// Kiểu cho test nạp các hàm thuần của lệnh một lần.
export declare const BAM_GOC: string;
export declare function bamDong(bamTruoc: string, d: Record<string, string | null>): string;
export declare function kiemDauVao(p: { email: unknown; ten: unknown }): { email: string; ten: string };
export declare function taoSql(p: {
  email: string;
  ten: string;
  bay: number;
  bamTruoc: string;
  khanCap: boolean;
  tatHaiNguoi?: boolean;
  goDongBang?: boolean;
  dangDongBang?: boolean;
  soPhatHanh?: number;
  emailCu?: string | null;
  hienCo: { id: string; email: string; vai_tro: string } | null;
  soChu: number;
}): { sql: string; bam: string };
