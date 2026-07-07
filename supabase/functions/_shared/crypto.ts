/**
 * AES-256-GCM encryption for provider credentials at rest.
 * Pure WebCrypto — runs identically in Node (≥20) and Deno Edge Functions.
 * Key: CREDENTIALS_ENCRYPTION_KEY, base64-encoded 32 bytes.
 * Payload format: base64(iv[12] || ciphertext+tag), prefixed with "v1:".
 */

function b64decode(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64encode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function importKey(keyB64: string): Promise<CryptoKey> {
  const raw = b64decode(keyB64);
  if (raw.length !== 32) throw new Error('CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (base64)');
  return crypto.subtle.importKey('raw', raw.buffer as ArrayBuffer, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptJson(value: unknown, keyB64: string): Promise<string> {
  const key = await importKey(keyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );
  const packed = new Uint8Array(iv.length + ciphertext.length);
  packed.set(iv);
  packed.set(ciphertext, iv.length);
  return `v1:${b64encode(packed)}`;
}

export async function decryptJson<T = unknown>(payload: string, keyB64: string): Promise<T> {
  if (!payload.startsWith('v1:')) throw new Error('unknown credential payload version');
  const packed = b64decode(payload.slice(3));
  const iv = packed.slice(0, 12);
  const ciphertext = packed.slice(12);
  const key = await importKey(keyB64);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext.buffer as ArrayBuffer,
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}
