import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson } from '../supabase/functions/_shared/crypto.ts';

const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
const OTHER_KEY = Buffer.from(new Uint8Array(32).fill(8)).toString('base64');

describe('credential encryption (AES-256-GCM)', () => {
  it('round-trips arbitrary JSON', async () => {
    const secret = { access_token: 'access-sandbox-123', refresh: 'r', nested: { a: [1, 2, 3] } };
    const payload = await encryptJson(secret, KEY);
    expect(payload.startsWith('v1:')).toBe(true);
    expect(payload).not.toContain('access-sandbox');
    await expect(decryptJson(payload, KEY)).resolves.toEqual(secret);
  });

  it('produces a different ciphertext every call (fresh IV)', async () => {
    const a = await encryptJson({ x: 1 }, KEY);
    const b = await encryptJson({ x: 1 }, KEY);
    expect(a).not.toBe(b);
  });

  it('fails with the wrong key (auth tag)', async () => {
    const payload = await encryptJson({ x: 1 }, KEY);
    await expect(decryptJson(payload, OTHER_KEY)).rejects.toThrow();
  });

  it('rejects short keys', async () => {
    await expect(encryptJson({ x: 1 }, Buffer.from('short').toString('base64'))).rejects.toThrow(
      /32 bytes/,
    );
  });

  it('rejects unknown payload versions', async () => {
    await expect(decryptJson('v9:abc', KEY)).rejects.toThrow(/version/);
  });
});
