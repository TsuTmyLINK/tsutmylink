import type { DongDaGhi } from '../worker/kiem-toan-bam';
export declare function kiemNhatKy(dong: readonly DongDaGhi[], moc?: string | null): Promise<{ ok: true; so_dong: number; dau_chuoi: string } | { ok: false; vi_sao: string }>;
