// Test cho các phát hiện của lượt rà độc lập PR #130 (T63 bản sao lưu giả mạo, Alarm bền, quyền lãnh đạo phụ trách, nhật ký chỉ thêm).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { Decrypter } from 'age-encryption';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/chuan-hoa';
import { lenhQuanTri } from '../src/quan-tri';
import { denMocSaoLuu, goi, guiLo, lenh, taoDonViGia, uuid7 } from './tien-ich';

const VB = { chieu: 'den', trich_yeu: 'Văn bản giả', do_khan: 0 };

type Ban = { luoc_do: number; bam: string; seq: number; don_vi: string; bang: Record<string, { cot: string[]; dong: (string | number | null)[][] }> };

async function banSaoLuu(donVi: string): Promise<Ban> {
  const r = await goi('/thu/sao-luu', { v: 1, don_vi: donVi });
  const [k] = (await r.json<{ ket_qua: { khoa_r2: string }[] }>()).ket_qua;
  const o = await env.SAO_LUU.get(k?.khoa_r2 ?? '');
  const d = new Decrypter();
  d.addIdentity(env.TEST_DANH_TINH_AGE);
  return JSON.parse(await d.decrypt(new Uint8Array(await (o as R2ObjectBody).arrayBuffer()), 'text')) as Ban;
}

// Kẻ có bản rõ sửa dữ liệu rồi TÍNH LẠI băm cho khớp.
function bamLai(b: Ban): Ban {
  return { ...b, bam: sha256Hex(JSON.stringify({ luoc_do: b.luoc_do, bang: b.bang })) };
}

function cot(b: Ban, bang: string, ten: string): number {
  return b.bang[bang]?.cot.indexOf(ten) ?? -1;
}

describe('bản sao lưu giả mạo (T63)', () => {
  it('sửa vai trò rồi tính lại băm ⇒ không khớp lượt sao lưu nào của máy chủ ⇒ 400, định tuyến giữ nguyên', async () => {
    const dv = await taoDonViGia();
    const b = await banSaoLuu(dv.don_vi);
    for (const d of b.bang['tai_khoan']?.dong ?? []) d[cot(b, 'tai_khoan', 'vai_tro')] = 'quan_tri';
    const r = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: bamLai(b), chuyen: true });
    expect(r.status).toBe(400);
    expect((await r.json<{ chi_tiet: string }>()).chi_tiet).toMatch(/không khớp lượt sao lưu/);
    const d = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>();
    expect(d?.do_ten).toBe(dv.don_vi);
  });

  it('DO tự kiểm nhất quán khi nạp: đơn vị lệch, bộ đếm seq lệch, chuỗi kiểm toán hỏng ⇒ từ chối, DO vẫn rỗng', async () => {
    const dv = await taoDonViGia();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const goc = await banSaoLuu(dv.don_vi);
    const hong: [string, (b: Ban) => void][] = [
      ['đơn vị lệch', (b) => {
        const d = b.bang['don_vi']?.dong[0];
        if (d) d[0] = uuid7();
      }],
      ['bộ đếm rỗng', (b) => {
        const t = b.bang['bo_dem'];
        if (t) t.dong = [];
      }],
      ['bộ đếm lệch', (b) => {
        const d = b.bang['bo_dem']?.dong.find((x) => x[0] === 'seq');
        if (d) d[1] = 999;
      }],
      ['điểm nén vượt seq', (b) => {
        const d = b.bang['bo_dem']?.dong.find((x) => x[0] === 'diem_nen');
        if (d) d[1] = 999;
      }],
      ['chuỗi kiểm toán hỏng', (b) => {
        const d = b.bang['nhat_ky']?.dong[0];
        if (d) d[cot(b, 'nhat_ky', 'ket_qua')] = 'gia';
      }],
    ];
    for (const [ten, sua] of hong) {
      const b = structuredClone(goc);
      sua(b);
      const stub = env.DON_VI.get(env.DON_VI.idFromName(`${dv.don_vi}~thu-${uuid7()}`));
      await runInDurableObject(stub, async (o, st) => {
        await expect(o.nhapSaoLuu(bamLai(b), 'x'), ten).rejects.toThrow(/^NAP: /);
        expect(st.storage.sql.exec('SELECT count(*) AS n FROM don_vi').one()['n'], ten).toBe(0);
      });
    }
  });
});

describe('Alarm sao lưu bền', () => {
  it('DO bị bỏ: Alarm xoá lịch và đánh dấu thôi, đánh thức lạnh không đặt lại', async () => {
    const dv = await taoDonViGia();
    const b = await banSaoLuu(dv.don_vi);
    const kp = await (await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: b, chuyen: true })).json<{ do_ten: string }>();
    // DO GỐC giờ không còn được định tuyến.
    const cu = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await denMocSaoLuu(cu);
    expect(await runDurableObjectAlarm(cu)).toBe(true);
    await runInDurableObject(cu, async (_o, st) => {
      expect(await st.storage.getAlarm()).toBeNull();
      expect(st.storage.sql.exec("SELECT count(*) AS n FROM _meta WHERE khoa = 'thoi_sao_luu'").one()['n']).toBe(1);
    });
    // DO mới được định tuyến có lịch.
    const moi = env.DON_VI.get(env.DON_VI.idFromName(kp.do_ten));
    expect(await runInDurableObject(moi, (_o, st) => st.storage.getAlarm())).not.toBeNull();
  });
});

describe('quyền và nhật ký', () => {
  it('lãnh đạo có phụ trách chưa tạo được văn bản ở TT1 (văn bản sẽ ngoài phạm vi xem của chính họ)', async () => {
    const dv = await taoDonViGia();
    const [k] = await lenh(dv.tb.pho_ct_b, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    expect(k?.ma_loi).toBe('khong_du_quyen');
  });

  it('lệnh bị từ chối gửi lại cùng khoá được xét lại (không nhớ kết quả từ chối)', async () => {
    const dv = await taoDonViGia();
    const khoa = uuid7();
    const id = uuid7();
    const [a] = await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: { chieu: 'den' } });
    expect(a?.ma_loi).toBe('du_lieu_sai');
    const [b] = await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: VB });
    expect(b?.ket_qua).toBe('ap');
  });

  it('nhật ký: INSERT OR REPLACE / chèn seq không liền sau ⇒ bị chặn', async () => {
    const dv = await taoDonViGia();
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi)), (_o, st) => {
      const sql = st.storage.sql;
      const cols = "(seq, luc, nguoi, hanh_dong, doi_tuong, ket_qua, bam_chuoi) VALUES (?, 0, 'x', 'x', 'x', 'x', 'x')";
      expect(() => sql.exec(`INSERT OR REPLACE INTO nhat_ky ${cols}`, 1)).toThrow(/lien tiep/);
      expect(() => sql.exec(`INSERT INTO nhat_ky ${cols}`, 999)).toThrow(/lien tiep/);
    });
  });

  it('khởi tạo trùng đơn vị ⇒ 409 xung_dot (không 500)', async () => {
    const dv = await taoDonViGia();
    const r = await goi('/thu/don-vi', { v: 1, don_vi: { id: dv.don_vi, ten: 'THỬ Trùng' }, bo_phan: [], tai_khoan: [] });
    expect(r.status).toBe(409);
  });
});

describe('khôi phục giữ trạng thái an ninh hiện tại (rà độc lập PR #137)', () => {
  it('khoá tài khoản, thu hồi thiết bị, hạ quyền SAU mốc sao lưu vẫn giữ sau khi khôi phục; tài khoản tạo sau mốc được báo để tạo lại', async () => {
    const dv = await taoDonViGia();
    const b = await banSaoLuu(dv.don_vi);
    const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.cong_chuc_a, khoa: true });
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: dv.tb.van_thu });
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.chu_tich, thay: { phu_trach: [dv.bp.a] } });
    const moi = uuid7();
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'tao_tai_khoan', id: moi, ho_ten: 'Mới', chuc_vu: '', bo_phan: dv.bp.a, vai_tro: 'cong_chuc', phu_trach: [] });
    const r = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: b, chuyen: true });
    expect(r.status).toBe(200);
    const kp = await r.json<{ do_ten: string; tai_khoan_thieu: string[]; trang_thai: { chuoi_toan_ven: boolean } }>();
    expect(kp.tai_khoan_thieu).toEqual([moi]);
    expect(kp.trang_thai.chuoi_toan_ven).toBe(true);
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(kp.do_ten)), (_o, st) => {
      const sql = st.storage.sql;
      expect(sql.exec<{ t: string }>('SELECT trang_thai AS t FROM tai_khoan WHERE id = ?', dv.tk.cong_chuc_a).one().t).toBe('khoa');
      expect(sql.exec<{ t: string }>('SELECT trang_thai AS t FROM thiet_bi WHERE id = ?', dv.tb.van_thu).one().t).toBe('thu_hoi');
      expect(sql.exec<{ p: string }>('SELECT phu_trach AS p FROM tai_khoan WHERE id = ?', dv.tk.chu_tich).one().p).toBe(JSON.stringify([dv.bp.a]));
    });
    const kq = await guiLo(dv.tb.cong_chuc_a, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(kq.status).toBe(401);
  });
});
