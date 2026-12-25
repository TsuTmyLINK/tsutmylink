// Rà độc lập toàn hệ (TT8): trần theo số lệnh, không ghi hộ người lạ, chuyển đơn vị không để việc rơi vào khe, lịch sao lưu sống lại sau khi chuyển.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import type { DonVi } from '../src/don-vi';
import type { Lenh } from '../src/lenh';
import type { Env } from '../src/env';
import { LoiKhoa } from '../src/khoa-du-lieu';
import { demCuaSo, mangIp } from '../src/phien';
import { khoiPhucDonVi, lenhQuanTri } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { saoLuuNgay, napXong } from './ban-thu';
import { type DonViGia, GOC, capMa, chay, denMocSaoLuu, goi, guiLo, kichHoatTho, lenh, phienCua, spki, taoCapKhoa, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
const luong = (b: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array> => new Response(b).body as ReadableStream<Uint8Array>;
const doTen = async (dv: DonViGia): Promise<string> => (await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>())?.do_ten ?? '';
const loLa = (n: number): unknown => ({ v: 1, lenh: Array.from({ length: n }, () => ({ khoa: uuid7(), loai: 'lenh_khong_co', du_lieu: {} })) });

// Chen việc vào ĐÚNG lúc Worker sắp đổi định tuyến.
function truocKhiChuyen(viec: () => Promise<void>): Env {
  const DB = new Proxy(env.DB, {
    get(goc, k) {
      if (k !== 'prepare') return Reflect.get(goc, k) as unknown;
      return (cau: string) => {
        const st = goc.prepare(cau);
        if (!cau.startsWith('UPDATE don_vi SET do_ten')) return st;
        return {
          bind: (...x: unknown[]) => ({
            run: async () => {
              await viec();
              return st.bind(...x).run();
            },
          }),
        };
      };
    },
  });
  return { ...env, DB };
}

describe('trần theo số lệnh', () => {
  it('lệnh bị từ chối: quá 200 trong một phút ⇒ cả lô 429 và KHÔNG ghi thêm dòng kiểm toán nào; máy khác không ảnh hưởng', async () => {
    const dv = await taoDonViGia();
    const truoc = (await trangThai(dv.don_vi)).so_nhat_ky;
    const ma: number[] = [];
    for (let i = 0; i < 6; i++) ma.push((await guiLo(dv.tb.cong_chuc_a, loLa(100))).status);
    // Phút có thể đổi giữa chừng một lần ⇒ nhiều nhất 4 lô lọt.
    expect(ma.filter((x) => x === 200).length).toBeLessThanOrEqual(4);
    expect(ma.at(-1)).toBe(429);
    expect((await trangThai(dv.don_vi)).so_nhat_ky - truoc).toBe(ma.filter((x) => x === 200).length * 100);
    expect((await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc' } }))[0]?.ket_qua).toBe('ap');
  });

  it('trần ngày: đã đủ số lệnh trong ngày ⇒ 429; sang ngày khác ⇒ nhận lại', async () => {
    const dv = await taoDonViGia();
    const tb = dv.tb.van_thu;
    const tao = (): Promise<Response> => guiLo(tb, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc' } }] });
    const dat = (ngayLui: number, soLenh: number, tuChoi: number): Promise<void> =>
      runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => {
        const ngay = Math.floor(Date.now() / 86_400_000) - ngayLui;
        st.storage.sql.exec('INSERT OR REPLACE INTO _meta (khoa, gia_tri) VALUES (?, ?)', `dem_lenh:${tb}`, [0, ngay, 0, soLenh, 0, tuChoi].join(','));
      });
    await dat(0, 3000, 0);
    const r = await tao();
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('3600');
    await dat(0, 10, 2000);
    expect((await tao()).status).toBe(429);
    await dat(1, 3000, 2000);
    expect((await tao()).status).toBe(200);
  });

  it('trần ngày của cả đơn vị: các máy khác đã dùng hết 5.000 lệnh ⇒ máy chưa gửi gì cũng phải chờ; số của ngày trước không tính', async () => {
    const dv = await taoDonViGia();
    const dat = (ngayLui: number): Promise<void> =>
      runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => {
        const ngay = Math.floor(Date.now() / 86_400_000) - ngayLui;
        for (const [tb, n] of [[dv.tb.van_thu, 3000], [dv.tb.chu_tich, 2000]] as const) st.storage.sql.exec('INSERT OR REPLACE INTO _meta (khoa, gia_tri) VALUES (?, ?)', `dem_lenh:${tb}`, [0, ngay, 0, n, 0, 0].join(','));
      });
    const tao = (): Promise<Response> => guiLo(dv.tb.truong_a, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc' } }] });
    await dat(0);
    const r = await tao();
    expect([r.status, r.headers.get('retry-after')]).toEqual([429, '3600']);
    await dat(1);
    expect((await tao()).status).toBe(200);
  });
});

describe('tệp bị từ chối tính chung trần', () => {
  it('hỏi tệp bằng mã bịa: quá trần thì 429 và không ghi thêm dòng kiểm toán', async () => {
    const dv = await taoDonViGia();
    const tb = dv.tb.cong_chuc_a;
    const o = stubDonVi(env, dv.don_vi);
    const truoc = (await trangThai(dv.don_vi)).so_nhat_ky;
    const ma: string[] = [];
    for (let i = 0; i < 450; i++) {
      const r = await o.moTep(tb, uuid7());
      ma.push(r.ok ? 'ok' : r.ma);
    }
    const ghi = ma.filter((x) => x === 'khong_tim_thay').length;
    // Phút có thể đổi giữa chừng một lần.
    expect(ghi).toBeLessThanOrEqual(400);
    expect(ma.at(-1)).toBe('qua_nhieu');
    expect((await trangThai(dv.don_vi)).so_nhat_ky - truoc).toBe(ghi);
    expect((await o.giuChoTep(tb, { id: uuid7(), van_ban: uuid7(), ten: 'a.pdf', co: 1, sha256: '0'.repeat(64) })).ok).toBe(false);
    expect((await trangThai(dv.don_vi)).so_nhat_ky - truoc).toBe(ghi);
  });
});

describe('lỗi của máy chủ', () => {
  it('khoá tệp hỏng ⇒ tạm ngưng, không tính vào trần từ chối của máy', async () => {
    const dv = await taoDonViGia();
    const tb = dv.tb.van_thu;
    await runInDurableObject(stubDonVi(env, dv.don_vi), async (o: DonVi) => {
      const x = o as unknown as { layBocDek: () => Promise<unknown>; demLenh: (t: string) => { tu_choi_ngay: number } };
      x.layBocDek = () => Promise.reject(new LoiKhoa('thử'));
      expect(await o.moTep(tb, uuid7())).toEqual({ ok: false, ma: 'tam_ngung' });
      expect(x.demLenh(tb).tu_choi_ngay).toBe(0);
    });
  });

  it('lỗi lạ giữa lô ⇒ cả lô vẫn được đếm', async () => {
    const dv = await taoDonViGia();
    const tb = dv.tb.van_thu;
    await runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => {
      const x = o as unknown as { motLenh: () => unknown; demLenh: (t: string) => { lenh_ngay: number } };
      x.motLenh = () => {
        throw new Error('lạ');
      };
      const l: Lenh = { khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: {} };
      expect(() => o.apLenh(tb, [l, l])).toThrow('lạ');
      expect(x.demLenh(tb).lenh_ngay).toBe(2);
    });
  });
});

describe('người chưa đăng nhập không làm D1 ghi', () => {
  it('mã thiết bị bịa và thân kích hoạt sai khuôn ⇒ không thêm dòng đếm nào', async () => {
    const dem = async (): Promise<number> => (await env.DB.prepare('SELECT count(*) AS n FROM dem_tan_suat').first<{ n: number }>())?.n ?? -1;
    const truoc = await dem();
    for (let i = 0; i < 5; i++) {
      expect((await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: uuid7() }, { khoa: null })).status).toBe(503);
      expect((await goi('/v1/phien', { v: 1, thiet_bi: uuid7(), thach_thuc: 'x', chu_ky: 'y' }, { khoa: null })).status).toBe(503);
      expect((await kichHoatTho('sai', 'x')).status).toBe(401);
    }
    expect(await dem()).toBe(truoc);
  });

  it('quá trần ⇒ từ chối mà KHÔNG ghi D1 nữa; cửa sổ kế đếm lại từ đầu', async () => {
    const khoa = `thu-${uuid7()}`;
    const gh = { tran: 3, cuaSo: 60_000 };
    const luc = 1_800_000_000_000;
    const goiDem = (l: number) => demCuaSo(env.DB, khoa, gh, l).then(() => 'qua', () => 'chan');
    const kq: string[] = [];
    for (let i = 0; i < 8; i++) kq.push(await goiDem(luc));
    expect(kq).toEqual(['qua', 'qua', 'qua', 'chan', 'chan', 'chan', 'chan', 'chan']);
    const dem = await env.DB.prepare('SELECT dem FROM dem_tan_suat WHERE khoa = ?').bind(khoa).first<{ dem: number }>();
    expect(dem?.dem).toBe(gh.tran + 1);
    expect(await goiDem(luc + gh.cuaSo)).toBe('qua');
  });

  it('IPv6: đổi địa chỉ trong cùng /64 không né được trần kích hoạt', async () => {
    expect(mangIp('2001:db8:0:12::1')).toBe(mangIp('2001:0db8:0000:0012:ffff:1:2:3'));
    expect(mangIp('2001:db8:0:13::1')).not.toBe(mangIp('2001:db8:0:12::1'));
    expect(mangIp('::1')).toBe('0:0:0:0::/64');
    expect(mangIp('192.0.2.7')).toBe('192.0.2.7');
    expect(mangIp('::ffff:192.0.2.7')).toBe('192.0.2.7');
    const dai = `2001:db8:${Math.floor(Math.random() * 65_000).toString(16)}:1`;
    const ma: number[] = [];
    for (let i = 1; i <= 21; i++) ma.push((await kichHoatTho('ABCDEFGH0000', 'x', { ip: `${dai}::${i.toString(16)}` })).status);
    expect(ma.at(-1)).toBe(429);
  });
});

describe('chuyển đơn vị khi khôi phục', () => {
  it('việc gửi tới trong lúc chuyển bị từ chối rõ ràng (503), không báo thành công rồi mất; WebSocket đang mở bị đóng', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const ma = await capMa(dv.don_vi, dv.tk.cong_chuc_a);
    const khoaMoi = await spki(await taoCapKhoa());
    const mo = await chay(new Request(`${GOC}/v1/ws?tu=0`, { headers: { upgrade: 'websocket', authorization: `Bearer ${await phienCua(dv.tb.van_thu)}`, 'cf-connecting-ip': uuid7() } }));
    const ws = mo.webSocket;
    if (ws === null) throw new Error('không mở được ws');
    ws.accept();
    const dong = new Promise<number>((xong) => {
      ws.addEventListener('close', (e) => {
        xong(e.code);
      });
    });
    const kq: Record<string, unknown> = {};
    const kp = await napXong(khoiPhucDonVi(
      truocKhiChuyen(async () => {
        const l = await guiLo(dv.tb.chu_tich, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Trong khe' } }] });
        kq['lenh'] = l.status;
        kq['cho'] = l.headers.get('retry-after');
        kq['quan_tri'] = await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.chu_tich, thay: { vai_tro: 'cong_chuc', bo_phan: dv.bp.a } }).then(() => 'ap', () => 'tu_choi');
        kq['kich_hoat'] = (await kichHoatTho(ma, khoaMoi)).status;
        kq['ws'] = (await chay(new Request(`${GOC}/v1/ws?tu=0`, { headers: { upgrade: 'websocket', authorization: `Bearer ${await phienCua(dv.tb.van_thu)}`, 'cf-connecting-ip': uuid7() } }))).status;
      }),
      dv.don_vi,
      ban.bam,
      luong(ban.gz),
      true,
    ));
    expect(kq).toEqual({ lenh: 503, cho: '30', quan_tri: 'tu_choi', kich_hoat: 503, ws: 503 });
    expect(await dong).toBe(4401);
    expect(kp.da_chuyen).toBe(true);
    // Nơi mới nhận việc ngay.
    expect((await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Sau chuyển' } }))[0]?.ket_qua).toBe('ap');
  });

  it('chuyển hỏng ⇒ nơi cũ được mở lại ngay; niêm phong bỏ quên ⇒ tự hết sau 5 phút', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const hong = truocKhiChuyen(() => Promise.reject(new Error('D1 hỏng')));
    await expect(khoiPhucDonVi(hong, dv.don_vi, ban.bam, luong(ban.gz), true)).rejects.toThrow('D1 hỏng');
    expect(await doTen(dv)).toBe(dv.don_vi);
    const tao = async (): Promise<number> => (await guiLo(dv.tb.chu_tich, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } }] })).status;
    expect(await tao()).toBe(200);
    const niem = (lui: number): Promise<void> =>
      runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => {
        st.storage.sql.exec("INSERT OR REPLACE INTO _meta (khoa, gia_tri) VALUES ('niem_phong', ?)", `${String(Date.now() - lui)},khac,`);
      });
    await niem(0);
    expect(await tao()).toBe(503);
    await niem(5 * 60 * 1000 + 1);
    expect(await tao()).toBe(200);
  });

  it('đã chuyển ⇒ nơi cũ không nhận ghi nữa dù quá 5 phút; trỏ tay về nơi cũ ⇒ tự mở', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const kp = await napXong(khoiPhucDonVi(env, dv.don_vi, ban.bam, luong(ban.gz), true));
    const cu = stubDonVi(env, dv.don_vi);
    const lo = (): Lenh[] => [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } }];
    await runInDurableObject(cu, (_o: DonVi, st) => {
      st.storage.sql.exec("UPDATE _meta SET gia_tri = '1,' || substr(gia_tri, instr(gia_tri, ',') + 1) WHERE khoa = 'niem_phong'");
    });
    expect(await cu.apLenh(dv.tb.chu_tich, lo())).toEqual({ ok: false, loi: 'tam_ngung' });
    expect(await cu.apLenh(dv.tb.chu_tich, lo())).toEqual({ ok: false, loi: 'tam_ngung' });
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ? AND do_ten = ?').bind(dv.don_vi, dv.don_vi, kp.do_ten).run();
    await cu.apLenh(dv.tb.chu_tich, lo());
    await vi.waitFor(async () => {
      expect((await cu.apLenh(dv.tb.chu_tich, lo())).ok).toBe(true);
    });
  });

  it('hai lượt khôi phục chồng nhau ⇒ lượt sau bị từ chối, quyền vừa hạ và việc vừa làm ở nơi mới còn nguyên', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const vb = uuid7();
    // Lượt B đọc nơi cũ, rồi lượt A chuyển xong trọn vẹn và mọi người làm việc tiếp, rồi B mới tới bước chuyển.
    let daChen = false;
    const DB = new Proxy(env.DB, {
      get(goc, k) {
        if (k !== 'prepare') return Reflect.get(goc, k) as unknown;
        return (cau: string) => {
          const st = goc.prepare(cau);
          if (!cau.includes('FROM sao_luu')) return st;
          return {
            bind: (...x: unknown[]) => ({
              first: async () => {
                if (!daChen) {
                  daChen = true;
                  await khoiPhucDonVi(env, dv.don_vi, ban.bam, luong(ban.gz), true);
                  await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.chu_tich, thay: { vai_tro: 'cong_chuc', bo_phan: dv.bp.a } });
                  expect((await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: vb, du_lieu: { chieu: 'den', trich_yeu: 'Sau lượt A' } }))[0]?.ket_qua).toBe('ap');
                }
                return st.bind(...x).first();
              },
            }),
          };
        };
      },
    });
    await expect(khoiPhucDonVi({ ...env, DB }, dv.don_vi, ban.bam, luong(ban.gz), true)).rejects.toMatchObject({ ma: 'da_chuyen_luot_khac' });
    const con = await runInDurableObject(stubDonVi(env, await doTen(dv)), (_o: DonVi, st) => ({
      vai: st.storage.sql.exec<{ v: string }>('SELECT vai_tro AS v FROM tai_khoan WHERE id = ?', dv.tk.chu_tich).one().v,
      vb: st.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM van_ban WHERE id = ?', vb).one().n,
    }));
    expect(con).toEqual({ vai: 'cong_chuc', vb: 1 });
  });

  it('lượt B bấm lúc lượt A đang chuyển ⇒ B bị từ chối, A chuyển xong', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const kp = await napXong(khoiPhucDonVi(
      truocKhiChuyen(() => expect(khoiPhucDonVi(env, dv.don_vi, ban.bam, luong(ban.gz), true)).rejects.toMatchObject({ ma: 'da_chuyen_luot_khac' })),
      dv.don_vi,
      ban.bam,
      luong(ban.gz),
      true,
    ));
    expect(await doTen(dv)).toBe(kp.do_ten);
  });

  it('định tuyến đổi ngay trước câu UPDATE ⇒ không chuyển đè, dấu niêm phong của lượt kia còn nguyên', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const cu = stubDonVi(env, dv.don_vi);
    const a = `${dv.don_vi}~kp-a`;
    const e = truocKhiChuyen(async () => {
      await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(a, dv.don_vi).run();
      await cu.daChuyenDi(a);
    });
    await expect(khoiPhucDonVi(e, dv.don_vi, ban.bam, luong(ban.gz), true)).rejects.toMatchObject({ ma: 'da_chuyen_luot_khac' });
    expect(await doTen(dv)).toBe(a);
    const dau = await runInDurableObject(cu, (_o: DonVi, st) => st.storage.sql.exec<{ v: string }>("SELECT gia_tri AS v FROM _meta WHERE khoa = 'niem_phong'").one().v);
    expect(dau.split(',').slice(1)).toEqual([a, '1']);
  });

  it('đang hỏi D1 để tự mở mà lượt mới chuyển xong ⇒ không gỡ nhầm dấu của lượt mới', async () => {
    const dv = await taoDonViGia();
    await runInDurableObject(stubDonVi(env, dv.don_vi), async (o: DonVi) => {
      const x = o as unknown as { dinhTuyen: () => Promise<boolean>; moLaiNeuDuocTro: () => Promise<boolean>; docNiemPhong: () => unknown };
      o.daChuyenDi('a');
      x.dinhTuyen = () => {
        o.daChuyenDi('b');
        return Promise.resolve(true);
      };
      expect(await x.moLaiNeuDuocTro()).toBe(false);
      expect(x.docNiemPhong()).toEqual({ luot: 'b', da_chuyen: true });
      x.dinhTuyen = () => Promise.resolve(true);
      expect(await x.moLaiNeuDuocTro()).toBe(true);
    });
  });

  it('lượt đang chuyển không bị lượt khác gỡ niêm phong', async () => {
    const dv = await taoDonViGia();
    const o = stubDonVi(env, dv.don_vi);
    expect(await o.niemPhong('a')).toBe(true);
    expect(await o.niemPhong('b')).toBe(false);
    await o.boNiemPhong('b');
    expect(await o.apLenh(dv.tb.chu_tich, [])).toEqual({ ok: false, loi: 'tam_ngung' });
    await o.boNiemPhong('a');
    expect((await o.apLenh(dv.tb.chu_tich, [])).ok).toBe(true);
  });

  it('D1 đã ghi mà báo lỗi ⇒ vẫn là chuyển xong; đọc lại cũng lỗi ⇒ báo chưa rõ và giữ niêm phong', async () => {
    const matPhanHoi = (docHong: boolean): Env => {
      let da = false;
      const DB = new Proxy(env.DB, {
        get(goc, k) {
          if (k !== 'prepare') return Reflect.get(goc, k) as unknown;
          return (cau: string) => {
            const st = goc.prepare(cau);
            if (docHong && da && cau.startsWith('SELECT do_ten')) throw new Error('D1 hỏng');
            if (!cau.startsWith('UPDATE don_vi SET do_ten')) return st;
            return {
              bind: (...x: unknown[]) => ({
                run: async () => {
                  await st.bind(...x).run();
                  da = true;
                  throw new Error('mất phản hồi');
                },
              }),
            };
          };
        },
      });
      return { ...env, DB };
    };
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const kp = await napXong(khoiPhucDonVi(matPhanHoi(false), dv.don_vi, ban.bam, luong(ban.gz), true));
    expect(kp.da_chuyen).toBe(true);
    expect(await doTen(dv)).toBe(kp.do_ten);

    const dv2 = await taoDonViGia();
    const ban2 = await saoLuuNgay(dv2.don_vi);
    await expect(khoiPhucDonVi(matPhanHoi(true), dv2.don_vi, ban2.bam, luong(ban2.gz), true)).rejects.toMatchObject({ ma: 'chuyen_chua_ro' });
    expect(await stubDonVi(env, dv2.don_vi).apLenh(dv2.tb.chu_tich, [])).toEqual({ ok: false, loi: 'tam_ngung' });
  });

  it('Alarm nổ ở nơi mới TRƯỚC lúc chuyển (đánh dấu thôi lịch) ⇒ sau khi chuyển vẫn có lịch và sao lưu đạt', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    let moi = '';
    const e = truocKhiChuyen(async () => {
      // Tên DO mới chỉ Worker biết: lấy từ dấu thời gian trong bảng của chính nó sau; ở đây chạy Alarm qua mọi DO khôi phục đang có.
      for (const s of tenDaTao) {
        await denMocSaoLuu(stubDonVi(env, s));
        await runDurableObjectAlarm(stubDonVi(env, s));
        moi = s;
      }
    });
    const tenDaTao: string[] = [];
    const DON_VI = new Proxy(env.DON_VI, {
      get(goc, k) {
        const v = Reflect.get(goc, k) as unknown;
        if (k === 'idFromName')
          return (t: string) => {
            if (t.includes('~kp-') && !tenDaTao.includes(t)) tenDaTao.push(t);
            return goc.idFromName(t);
          };
        return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(goc) : v;
      },
    });
    const kp = await napXong(khoiPhucDonVi({ ...e, DON_VI }, dv.don_vi, ban.bam, luong(ban.gz), true));
    expect(moi).toBe(kp.do_ten);
    const xem = (): Promise<{ alarm: number | null; thoi: number }> =>
      runInDurableObject(stubDonVi(env, kp.do_ten), async (_o: DonVi, st) => ({
        alarm: await st.storage.getAlarm(),
        thoi: st.storage.sql.exec("SELECT 1 FROM _meta WHERE khoa = 'thoi_sao_luu'").toArray().length,
      }));
    expect(await xem()).toMatchObject({ thoi: 0, alarm: expect.any(Number) as number });
    expect((await saoLuuNgay(kp.do_ten)).bam).not.toBe('');

    // Lưới an toàn: `batLich` không chạy được ⇒ lô lệnh đầu tiên bật lại.
    await runInDurableObject(stubDonVi(env, kp.do_ten), async (_o: DonVi, st) => {
      st.storage.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('thoi_sao_luu', '1')");
      await st.storage.deleteAlarm();
    });
    await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } });
    await expect.poll(xem).toMatchObject({ thoi: 0, alarm: expect.any(Number) as number });
  });
});
