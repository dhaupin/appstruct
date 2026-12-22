import { describe, it, expect } from 'vitest';
import { decrypt, encrypt, generateId, hash } from '../src/index';

describe('generateId', () => {
  it('generates id', () => {
    const id = generateId();
    expect(id).toBeTruthy();
  });
});

describe('hash', () => {
  it('hashes string', async () => {
    const h = await hash('test');
    expect(h).toBeTruthy();
  });
});

describe('the legacy encrypt wire format', () => {
  it('round-trips a small payload and keeps the base64 it always produced', async () => {
    const encrypted = await encrypt('hello', 'pw');

    // Standard base64 with padding, not base64url: the legacy format is fixed.
    expect(encrypted).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    // salt(16) + iv(12) + 'hello'(5) + GCM tag(16)
    expect(atob(encrypted)).toHaveLength(16 + 12 + 5 + 16);
    await expect(decrypt(encrypted, 'pw')).resolves.toBe('hello');
  });

  it('round-trips a payload past the spread limit, which the old btoa spread could not', async () => {
    const big = 'a'.repeat(2 * 1024 * 1024);

    const encrypted = await encrypt(big, 'pw');

    await expect(decrypt(encrypted, 'pw')).resolves.toBe(big);
  });

  it('round-trips a multi-byte payload, so the byte count is not the character count', async () => {
    const text = '한'.repeat(300_000);

    const encrypted = await encrypt(text, 'pw');

    await expect(decrypt(encrypted, 'pw')).resolves.toBe(text);
  });
});
