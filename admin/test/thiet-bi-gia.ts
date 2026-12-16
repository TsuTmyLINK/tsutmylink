// Bộ xác thực WebAuthn giả cho test (ES256, attestation "none"): dựng phản hồi đăng ký/xác thực ĐÚNG định dạng như trình duyệt gửi,
// để kiểm luồng thật của @simplewebauthn/server ở Worker - kể cả ca sai origin, sai rpId, thiếu UV, phát lại.
import { encodeCBOR } from '@levischuck/tiny-cbor';

export function b64u(b: Uint8Array | ArrayBuffer | string): string {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function noi(...ds: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(ds.reduce((a, d) => a + d.length, 0)));
  let i = 0;
  for (const d of ds) {
    out.set(d, i);
    i += d.length;
  }
  return out;
}

async function sha256(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
}

function soNguyen(n: number, byte: number): Uint8Array {
  const out = new Uint8Array(byte);
  for (let i = byte - 1; i >= 0; i--) {
    out[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return out;
}

// ECDSA của WebCrypto trả r||s; WebAuthn cần DER.
function derTuRaw(raw: Uint8Array): Uint8Array {
  const so = (x: Uint8Array) => {
    let i = 0;
    while (i < x.length - 1 && x[i] === 0) i++;
    let v = x.slice(i);
    if ((v[0] ?? 0) & 0x80) v = noi(new Uint8Array([0]), v);
    return noi(new Uint8Array([0x02, v.length]), v);
  };
  const r = so(raw.slice(0, 32));
  const s = so(raw.slice(32));
  return noi(new Uint8Array([0x30, r.length + s.length]), r, s);
}

export interface TuyChon {
  challenge: string;
  rp?: { id?: string };
  rpId?: string;
}

export class ThietBiGia {
  readonly idCred = b64u(crypto.getRandomValues(new Uint8Array(16)));
  dem = 0;
  private cap!: CryptoKeyPair;

  static async tao(): Promise<ThietBiGia> {
    const t = new ThietBiGia();
    t.cap = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    return t;
  }

  private async authData(rpId: string, coAT: boolean, uv: boolean): Promise<Uint8Array> {
    const co = 0x01 | (uv ? 0x04 : 0) | (coAT ? 0x40 : 0);
    this.dem += 1;
    const dau = noi(await sha256(new TextEncoder().encode(rpId)), new Uint8Array([co]), soNguyen(this.dem, 4));
    if (!coAT) return dau;
    // Khoá công khai thô P-256 dạng không nén: 0x04 || x(32) || y(32).
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', this.cap.publicKey));
    const x = raw.slice(1, 33);
    const y = raw.slice(33, 65);
    const cose = encodeCBOR(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, x],
        [-3, y],
      ]),
    );
    const id = Uint8Array.from(atob(this.idCred.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return noi(dau, new Uint8Array(16), soNguyen(id.length, 2), id, cose);
  }

  async dangKy(tc: TuyChon, p: { origin: string; rpId?: string; uv?: boolean }) {
    const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: tc.challenge, origin: p.origin, crossOrigin: false }));
    const ad = await this.authData(p.rpId ?? tc.rp?.id ?? '', true, p.uv ?? true);
    const att = encodeCBOR(
      new Map<string, string | Uint8Array | Map<string, number>>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, number>()],
        ['authData', ad],
      ]),
    );
    return {
      id: this.idCred,
      rawId: this.idCred,
      type: 'public-key',
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ['internal'] },
      clientExtensionResults: {},
    };
  }

  async xacThuc(tc: TuyChon, p: { origin: string; rpId?: string; uv?: boolean }) {
    const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: tc.challenge, origin: p.origin, crossOrigin: false }));
    const ad = await this.authData(p.rpId ?? tc.rpId ?? '', false, p.uv ?? true);
    const ky = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.cap.privateKey, noi(ad, await sha256(clientData))));
    return {
      id: this.idCred,
      rawId: this.idCred,
      type: 'public-key',
      response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(ad), signature: b64u(derTuRaw(ky)) },
      clientExtensionResults: {},
    };
  }
}
