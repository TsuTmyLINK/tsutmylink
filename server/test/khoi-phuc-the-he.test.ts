// Khôi phục (TT8, rà PR #144): nạp được bản sao lưu của lược đồ cũ hơn, và khôi phục mở "thế hệ" seq mới để con trỏ cũ phải tải lại.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { BANG_SAO_LUU, LUOC_DO, dungLaiLuocDo } from '../src/luoc-do';
import { type Ban, dongGoi, khoiPhuc, napBan, napGoi, xuatBan } from './ban-thu';
import { goi, lenh, phienCua, taoDonViGia, trangThai, uuid7 } from './tien-ich';

type Gia = Awaited<ReturnType<typeof taoDonViGia>>;

const VB = { chieu: 'den', trich_yeu: 'Văn bản giả', do_khan: 0 };
const doRong = () => env.DON_VI.get(env.DON_VI.idFromName(`thu-${uuid7()}`));
async function xuat(dv: Gia): Promise<Ban> {
  const r = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>();
  return xuatBan(env.DON_VI.get(env.DON_VI.idFromName(r?.do_ten ?? '')));
}

async function taoVanBan(dv: Gia, so: number): Promise<void> {
  for (let i = 0; i < so; i++) expect((await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }))[0]?.ket_qua).toBe('ap');
}

// Bản sao lưu như máy chủ ở lược đồ `n` đã xuất: đúng bảng, đúng cột của lược đồ đó (lấy từ chính các bước nâng, không chép tay).
async function chieuVe(b: Ban, n: number): Promise<Ban> {
  const cot = await runInDurableObject(doRong(), (_o: DonVi, st) =>
    st.storage.transactionSync(() => {
      dungLaiLuocDo(st.storage.sql, n);
      const co = st.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray();
      return BANG_SAO_LUU.filter(([t]) => co.some((r) => r.name === t)).map(([t]) => ({ t, c: st.storage.sql.exec(`SELECT * FROM ${t} LIMIT 0`).columnNames }));
    }),
  );
  const bang: Ban['bang'] = {};
  for (const { t, c } of cot) {
    const p = b.bang[t];
    if (p === undefined) throw new Error(t);
    const viTri = c.map((x) => p.cot.indexOf(x));
    // `diem_nen` do bước V4 gieo.
    const dong = p.dong.filter((d) => t !== 'bo_dem' || n >= 4 || d[0] !== 'diem_nen');
    bang[t] = { cot: c, dong: dong.map((d) => viTri.map((i) => d[i] ?? null)) };
  }
  return { ...b, luoc_do: n, bang };
}

describe('nạp bản sao lưu lược đồ cũ', () => {
  it('mọi lược đồ từ 1 tới ngay trước bản hiện hành: nạp rồi nâng, đủ dữ liệu, chuỗi kiểm toán toàn vẹn', async () => {
    const dv = await taoDonViGia();
    await taoVanBan(dv, 3);
    const goc = await xuat(dv);
    for (let n = 1; n < LUOC_DO.length; n++) {
      const cu = await chieuVe(goc, n);
      const dich = doRong();
      expect(await napBan(dich, cu), `lược đồ ${String(n)}`).toBe('dat');
      const tt = await runInDurableObject(dich, (o: DonVi) => o.trangThai());
      // Gửi lại đúng bản đã nạp: chỉ kiểm tệp rồi dùng lại, kể cả khi tệp ở lược đồ cũ.
      expect(await napBan(dich, cu), `gửi lại, lược đồ ${String(n)}`).toBe('dat');
      const sau = await xuatBan(dich);
      expect(tt).toMatchObject({ luoc_do: LUOC_DO.length, seq: goc.seq, chuoi_toan_ven: true });
      expect(sau.bang['van_ban']).toEqual(goc.bang['van_ban']);
      expect(sau.bang['thiet_bi']?.cot).toEqual(goc.bang['thiet_bi']?.cot);
      expect(sau.bang['thay_doi']?.dong.length).toBe(goc.bang['thay_doi']?.dong.length);
    }
  });

  it('lượt nạp thử đang đọc tệp mà lượt khác áp quyền vào chính nơi đó ⇒ báo gửi lại, không trả số liệu lẫn của lượt kia', async () => {
    const dv = await taoDonViGia();
    await taoVanBan(dv, 1);
    const dich = doRong();
    const { bam, gz } = await dongGoi(await xuat(dv));
    expect(await napGoi(dich, gz, bam, dv.don_vi)).toBe('dat');
    const ket = await runInDurableObject(dich, async (o: DonVi) => {
      // Tệp tới từng nửa; lượt kia chen vào giữa hai nửa.
      let nua = 0;
      const luong = new ReadableStream<Uint8Array>(
        {
          async pull(c) {
            if (nua++ === 0) {
              c.enqueue(gz.slice(0, 100));
              return;
            }
            await o.nhanLuot('hai');
            o.apAnNinh(o.anNinh(), 'hai');
            c.enqueue(gz.slice(100));
            c.close();
          },
        },
        { highWaterMark: 0 },
      );
      return o.nhapSaoLuu(luong, bam, dv.don_vi, 'thu').then(() => 'dat', (e: unknown) => (e instanceof Error ? e.message : ''));
    });
    expect(ket).toContain('gửi lại');
  });

  it('lược đồ mới hơn máy chủ, 0, lẻ ⇒ từ chối; khai sai lược đồ ⇒ từ chối, DO vẫn rỗng và dùng được', async () => {
    const dv = await taoDonViGia();
    await taoVanBan(dv, 1);
    const goc = await xuat(dv);
    const dich = doRong();
    for (const n of [LUOC_DO.length + 1, 0, 1.5]) {
      expect(await napBan(dich, { ...goc, luoc_do: n })).toContain('NAP: bản sao lưu lược đồ');
    }
    const sai = { ...(await chieuVe(goc, 5)), luoc_do: 6 };
    expect(await napBan(dich, sai)).toContain('NAP: ');
    expect(await runInDurableObject(dich, (o: DonVi) => o.trangThai())).toMatchObject({ luoc_do: LUOC_DO.length, seq: 0 });
    expect(await napBan(dich, goc)).toBe('dat');
  });
});

describe('thế hệ mới sau khôi phục', () => {
  it('con trỏ trước khôi phục luôn nhận 410, kể cả khi đã có nhiều thay đổi mới; bản sao lưu ngay sau đó nạp lại được', async () => {
    const dv = await taoDonViGia();
    await taoVanBan(dv, 3);
    // Lượt sao lưu ĐẠT trong D1: nguồn gốc mà máy chủ đòi khi khôi phục.
    expect((await goi('/thu/sao-luu', { v: 1, don_vi: dv.don_vi })).status).toBe(200);
    const b = await xuat(dv);
    // Hai thay đổi sau mốc sao lưu ⇒ thiết bị đang giữ con trỏ cao hơn mốc.
    await taoVanBan(dv, 2);
    const conTro = (await trangThai(dv.don_vi)).seq;
    expect(conTro).toBe(b.seq + 2);
    expect((await khoiPhuc(dv.don_vi, b, true)).status).toBe(200);
    // Bộ đếm đang đứng ở điểm nén, chưa có thay đổi mới.
    expect(await napBan(doRong(), await xuat(dv))).toBe('dat');
    // Nhiều thay đổi hơn số đã mất: đếm tiếp từ mốc sao lưu thì con trỏ cũ sẽ kéo tiếp và bỏ sót.
    await taoVanBan(dv, 4);
    const khoa = await phienCua(dv.tb.van_thu);
    for (const tu of [0, b.seq, conTro]) expect((await goi(`/v1/thay-doi?tu=${String(tu)}`, undefined, { khoa })).status, String(tu)).toBe(410);
    const anh = await (await goi('/v1/anh-chup', undefined, { khoa })).json<{ seq: number }>();
    expect((await goi(`/v1/thay-doi?tu=${String(anh.seq)}`, undefined, { khoa })).status).toBe(200);
  });

  it('lệnh soạn trước khôi phục, gửi sau khi version mới đã đuổi kịp ⇒ xung_dot, không đè chữ mới', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    const sua = async (base: number, duLieu: Record<string, unknown>) => (await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: base, du_lieu: duLieu }))[0];
    expect((await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB }))[0]?.ket_qua).toBe('ap');
    expect((await goi('/thu/sao-luu', { v: 1, don_vi: dv.don_vi })).status).toBe(200);
    const b = await xuat(dv);
    // Máy A đã thấy version 3 rồi mất mạng, còn giữ một lệnh sửa trích yếu soạn trên version 3.
    for (const v of [1, 2]) expect((await sua(v, { ghi_chu_so: `trước ${String(v)}` }))?.ket_qua).toBe('ap');
    expect((await khoiPhuc(dv.don_vi, b, true)).status).toBe(200);
    // Sau khôi phục: người khác sửa trích yếu, rồi thêm hai lần sửa trường khác (đếm tiếp thì tới version 4 > 3).
    const goc = 1_000_001;
    expect((await sua(goc, { trich_yeu: 'Chữ mới' }))?.ket_qua).toBe('ap');
    for (const v of [1, 2]) expect((await sua(goc + v, { ghi_chu_so: `sau ${String(v)}` }))?.ket_qua).toBe('ap');
    expect(await sua(3, { trich_yeu: 'Chữ cũ' })).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'xung_dot' });
    const vb = await (await goi(`/thu/don-vi/${dv.don_vi}/van-ban/${id}`)).json<{ van_ban: Record<string, unknown> }>();
    expect(vb.van_ban['trich_yeu']).toBe('Chữ mới');
  });
});
