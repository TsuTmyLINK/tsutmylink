// Kiểu cho test nạp hàm thuần của lệnh sao lưu.
export declare function bamSql(sql: string): string;
export declare function kiemBanSao(sql: string, moc?: string | null): Promise<{ so_dong: Record<string, number>; dau_chuoi: string; sha256: string }>;
export declare function mocTruoc(thuMuc: string, csdl: string): string | null;
