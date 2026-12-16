// Tiện ích dùng chung: thời gian, mã ngẫu nhiên, băm. Không I/O.

export function b64url(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Mã ngẫu nhiên `soByte` byte (mặc định 32 = 256 bit), base64url.
export function maNgauNhien(soByte = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(soByte)));
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function isoLuc(ms: number): string {
  return new Date(ms).toISOString();
}

export function msTuIso(s: string | null | undefined): number {
  if (!s) return Number.NaN;
  return Date.parse(s);
}

// So sánh hằng thời gian (không rò số ký tự khớp) cho hai mã cùng độ dài.
export function bangNhau(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let khac = 0;
  for (let i = 0; i < a.length; i++) khac |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return khac === 0;
}
