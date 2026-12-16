// JWKS của Access: đệm tối đa 1 giờ (ADR-0019 L2); không tải được hoặc rỗng ⇒ ném (bên gọi từ chối, KHÔNG mở).
// Gặp `kid` lạ thì tải lại, nhưng không quá một lần mỗi phút (tránh để kẻ gửi JWT giả khiến Worker gọi ra liên tục).
export interface DemJwks {
  team: string;
  khoa: JsonWebKey[];
  hetMs: number;
  taiLuc: number;
}

export const HAN_DEM_MS = 60 * 60_000;
export const GIAN_CACH_TAI_MS = 60_000;

let dem: DemJwks | null = null;

// Chỉ cho test.
export function xoaDemJwks(): void {
  dem = null;
}

export async function khoaAccess(team: string, kid: string | null, nowMs: number, tai: typeof fetch = fetch): Promise<JsonWebKey[]> {
  const conHan = dem !== null && dem.team === team && nowMs < dem.hetMs;
  const coKid = dem !== null && (!kid || dem.khoa.some((k) => (k as { kid?: string }).kid === kid));
  if (dem && conHan && coKid) return dem.khoa;
  // kid lạ trong lúc đệm còn hạn: chỉ tải lại khi đã quá giãn cách.
  if (dem && conHan && !coKid && nowMs - dem.taiLuc < GIAN_CACH_TAI_MS) return dem.khoa;
  // Runtime Workers KHÔNG nhận `redirect: 'error'` (ném TypeError ⇒ mọi request bị 403). `manual`: 3xx có `ok=false` nên vẫn đóng.
  const res = await tai(`https://${team}/cdn-cgi/access/certs`, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error('jwks-http');
  const j = await res.json<{ keys?: unknown }>();
  const keys = Array.isArray(j.keys) ? (j.keys as JsonWebKey[]) : [];
  if (keys.length === 0) throw new Error('jwks-rong');
  dem = { team, khoa: keys, hetMs: nowMs + HAN_DEM_MS, taiLuc: nowMs };
  return keys;
}
