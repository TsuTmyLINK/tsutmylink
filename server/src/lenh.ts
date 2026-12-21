// Khuôn lô lệnh `POST /v1/lenh` (dong-bo.md mục 3, openapi `Lenh`). Lỗi khuôn ⇒ cả yêu cầu bị từ chối (400/413); lỗi nghiệp vụ của từng
// lệnh ⇒ nằm trong `ket_qua` của lệnh đó (Durable Object xử lý).
import { laUuidV7 } from './chuan-hoa';
import { LoiApi } from './phan-hoi';
import { chiCoKhoa, laDoiTuong } from './than';

export const TRAN_LO = 100;

export interface Lenh {
  khoa: string;
  loai: string;
  id?: string;
  base_version?: number;
  du_lieu: Record<string, unknown>;
}

export function kiemLo(than: Record<string, unknown>, them: readonly string[] = []): Lenh[] {
  chiCoKhoa(than, ['v', 'lenh'], them);
  const lo = than['lenh'];
  if (!Array.isArray(lo) || lo.length === 0) throw new LoiApi('du_lieu_sai', 'Lô lệnh rỗng.');
  if (lo.length > TRAN_LO) throw new LoiApi('qua_lon', `Tối đa ${String(TRAN_LO)} lệnh mỗi lô.`);
  const daCo = new Set<string>();
  return lo.map((l: unknown): Lenh => {
    if (!laDoiTuong(l)) throw new LoiApi('du_lieu_sai');
    chiCoKhoa(l, ['khoa', 'loai', 'du_lieu'], ['id', 'base_version']);
    const { khoa, loai, id, base_version, du_lieu } = l;
    if (!laUuidV7(khoa) || daCo.has(khoa)) throw new LoiApi('du_lieu_sai', 'khoa phải là UUIDv7, không trùng trong lô.');
    daCo.add(khoa);
    if (typeof loai !== 'string' || !/^[a-z_]{1,64}$/.test(loai)) throw new LoiApi('du_lieu_sai', 'loai sai.');
    if (!laDoiTuong(du_lieu)) throw new LoiApi('du_lieu_sai', 'du_lieu phải là đối tượng.');
    const kq: Lenh = { khoa, loai, du_lieu };
    if (id !== undefined) {
      if (!laUuidV7(id)) throw new LoiApi('du_lieu_sai', 'id phải là UUIDv7.');
      kq.id = id;
    }
    if (base_version !== undefined) {
      if (typeof base_version !== 'number' || !Number.isSafeInteger(base_version) || base_version < 1) throw new LoiApi('du_lieu_sai', 'base_version sai.');
      kq.base_version = base_version;
    }
    return kq;
  });
}
