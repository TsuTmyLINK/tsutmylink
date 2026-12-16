// Chuyển tuỳ chọn WebAuthn dạng JSON (máy chủ) ⇄ đối tượng trình duyệt. Viết tay thay vì thư viện: không thêm phụ thuộc phía trình duyệt.

function sangBuffer(s: string): ArrayBuffer {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function sangChuoi(b: ArrayBuffer | null): string | undefined {
  if (!b) return undefined;
  let s = '';
  for (const c of new Uint8Array(b)) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface MoTaJson {
  id: string;
  type: 'public-key';
  transports?: AuthenticatorTransport[];
}

interface TaoJson {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: MoTaJson[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

interface LayJson {
  challenge: string;
  rpId?: string;
  timeout?: number;
  allowCredentials?: MoTaJson[];
  userVerification?: UserVerificationRequirement;
}

const moTa = (d: MoTaJson): PublicKeyCredentialDescriptor => ({ id: sangBuffer(d.id), type: d.type, ...(d.transports ? { transports: d.transports } : {}) });

export async function taoPasskey(tc: TaoJson): Promise<unknown> {
  const pk: PublicKeyCredentialCreationOptions = {
    challenge: sangBuffer(tc.challenge),
    rp: tc.rp,
    user: { id: sangBuffer(tc.user.id), name: tc.user.name, displayName: tc.user.displayName },
    pubKeyCredParams: tc.pubKeyCredParams,
    excludeCredentials: (tc.excludeCredentials ?? []).map(moTa),
    ...(tc.timeout ? { timeout: tc.timeout } : {}),
    ...(tc.authenticatorSelection ? { authenticatorSelection: tc.authenticatorSelection } : {}),
    attestation: tc.attestation ?? 'none',
  };
  const c = (await navigator.credentials.create({ publicKey: pk })) as PublicKeyCredential | null;
  if (!c) throw new Error('Đã huỷ.');
  const r = c.response as AuthenticatorAttestationResponse;
  return {
    id: c.id,
    rawId: sangChuoi(c.rawId),
    type: c.type,
    response: { clientDataJSON: sangChuoi(r.clientDataJSON), attestationObject: sangChuoi(r.attestationObject), transports: r.getTransports() },
    clientExtensionResults: c.getClientExtensionResults(),
    authenticatorAttachment: c.authenticatorAttachment,
  };
}

export async function dungPasskey(tc: LayJson): Promise<unknown> {
  const pk: PublicKeyCredentialRequestOptions = {
    challenge: sangBuffer(tc.challenge),
    allowCredentials: (tc.allowCredentials ?? []).map(moTa),
    userVerification: tc.userVerification ?? 'required',
    ...(tc.rpId ? { rpId: tc.rpId } : {}),
    ...(tc.timeout ? { timeout: tc.timeout } : {}),
  };
  const c = (await navigator.credentials.get({ publicKey: pk })) as PublicKeyCredential | null;
  if (!c) throw new Error('Đã huỷ.');
  const r = c.response as AuthenticatorAssertionResponse;
  return {
    id: c.id,
    rawId: sangChuoi(c.rawId),
    type: c.type,
    response: {
      clientDataJSON: sangChuoi(r.clientDataJSON),
      authenticatorData: sangChuoi(r.authenticatorData),
      signature: sangChuoi(r.signature),
      userHandle: sangChuoi(r.userHandle),
    },
    clientExtensionResults: c.getClientExtensionResults(),
    authenticatorAttachment: c.authenticatorAttachment,
  };
}

export type { LayJson, TaoJson };
