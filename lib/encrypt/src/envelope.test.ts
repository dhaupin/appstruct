import { describe, it, expect, afterEach } from 'vitest';
import {
  DEFAULT_ITERATIONS,
  encrypt,
  fromBase64Url,
  inspectEnvelope,
  nonceUsage,
  open,
  seal,
  setNonceBudget,
  toBase64Url,
} from './index';

const PREFIX = 'enc.v2.';
const decode = (text: string) => new TextDecoder().decode(fromBase64Url(text));
const encode = (text: string) => new TextEncoder().encode(text);

const parts = (envelope: string) => envelope.slice(PREFIX.length).split('.');

const withHeader = (envelope: string, mutate: (header: any) => void) => {
  const [header, body] = parts(envelope);
  const parsed = JSON.parse(decode(header));
  mutate(parsed);
  return `${PREFIX}${toBase64Url(encode(JSON.stringify(parsed)))}.${body}`;
};

const quick = { iterations: 1000 };

// The budget is module state: leave it where the rest of the suite expects it.
afterEach(() => setNonceBudget(2 ** 31));

describe('the envelope format', () => {
  it('round-trips and describes itself', async () => {
    const sealed = await seal('a secret', 'pw', quick);
    expect(sealed.startsWith(PREFIX)).toBe(true);
    expect(await open(sealed, 'pw')).toBe('a secret');

    const header = inspectEnvelope(sealed);
    expect(header).toMatchObject({ v: 2, alg: 'AES-GCM', kid: 'k1' });
    expect(header.kdf).toMatchObject({ n: 'PBKDF2', h: 'SHA-256', i: 1000 });
  });

  it('records the work factor, so raising the default cannot orphan old data', async () => {
    expect(DEFAULT_ITERATIONS).toBeGreaterThanOrEqual(210_000);

    const old = await seal('written yesterday', 'pw', { iterations: 1000 });
    expect(inspectEnvelope(old).kdf.i).toBe(1000);
    expect(await open(old, 'pw')).toBe('written yesterday');
  });

  it('survives a megabyte, which a spread into btoa would not', async () => {
    const big = 'x'.repeat(1024 * 1024);
    const sealed = await seal(big, 'pw', quick);
    expect(await open(sealed, 'pw')).toBe(big);
  });
});

describe('key ids and rotation', () => {
  it('opens with the password for the kid the envelope names', async () => {
    const sealed = await seal('rotating', 'pw-one', { ...quick, kid: 'k1' });
    const ring = { k1: 'pw-one', k2: 'pw-two' };

    expect(await open(sealed, { keys: ring })).toBe('rotating');
    await expect(open(sealed, { keys: { k2: 'pw-two' } })).rejects.toThrow(/no password for key "k1"/);
  });

  it('lets a new key write and an old key still read', async () => {
    const ring = { k1: 'pw-one', k2: 'pw-two' };
    const oldEnvelope = await seal('old', 'pw-one', { ...quick, kid: 'k1' });
    const newEnvelope = await seal('new', 'pw-two', { ...quick, kid: 'k2' });

    expect(inspectEnvelope(newEnvelope).kid).toBe('k2');
    expect(await open(oldEnvelope, { keys: ring })).toBe('old');
    expect(await open(newEnvelope, { keys: ring })).toBe('new');
  });

  it('refuses a kid that is not a key id', async () => {
    await expect(seal('x', 'pw', { kid: 'has space' })).rejects.toThrow(/not a key id/);
  });
});

describe('authentication', () => {
  it('refuses a wrong password without saying which part failed', async () => {
    const sealed = await seal('secret', 'pw-one', quick);
    await expect(open(sealed, 'pw-two')).rejects.toThrow(/did not authenticate/);
  });

  it('catches a swapped key id even when the password is the same', async () => {
    const sealed = await seal('secret', 'pw', { ...quick, kid: 'k1' });
    const tampered = withHeader(sealed, (header) => {
      header.kid = 'k2';
    });

    await expect(open(tampered, { keys: { k1: 'pw', k2: 'pw' } })).rejects.toThrow(/did not authenticate/);
  });

  it('catches a lowered work factor, a swapped iv and a cut ciphertext', async () => {
    const sealed = await seal('secret', 'pw', quick);

    await expect(open(withHeader(sealed, (h) => { h.kdf.i = 100000; }), 'pw')).rejects.toThrow(/did not authenticate/);
    await expect(open(withHeader(sealed, (h) => { h.iv = toBase64Url(new Uint8Array(12)); }), 'pw')).rejects.toThrow(/did not authenticate/);

    const [header, body] = parts(sealed);
    const cut = `${PREFIX}${header}.${body.slice(0, Math.max(1, body.length - 4))}`;
    await expect(open(cut, 'pw')).rejects.toThrow(/did not authenticate/);
  });

  it('binds the caller context as aad', async () => {
    const sealed = await seal('row 42', 'pw', { ...quick, aad: 'tenant:acme' });

    expect(inspectEnvelope(sealed).aad).toBe('tenant:acme');
    expect(await open(sealed, { keys: { k1: 'pw' }, aad: 'tenant:acme' })).toBe('row 42');
    await expect(open(sealed, { keys: { k1: 'pw' }, aad: 'tenant:other' })).rejects.toThrow(/aad does not match/);
    await expect(open(sealed, { keys: { k1: 'pw' } })).rejects.toThrow(/aad does not match/);
  });
});

describe('the guard rails', () => {
  it('refuses an envelope version it does not read', async () => {
    const sealed = await seal('x', 'pw', quick);
    await expect(open(withHeader(sealed, (h) => { h.v = 3; }), 'pw')).rejects.toThrow(/unsupported envelope version 3/);
  });

  it('refuses an unknown header field rather than ignoring it', async () => {
    const sealed = await seal('x', 'pw', quick);
    await expect(open(withHeader(sealed, (h) => { h.extra = true; }), 'pw')).rejects.toThrow(/unknown header field "extra"/);
  });

  it('refuses a hostile work factor, in either direction', async () => {
    const sealed = await seal('x', 'pw', quick);

    await expect(open(withHeader(sealed, (h) => { h.kdf.i = 10_000_001; }), 'pw')).rejects.toThrow(/iterations out of range/);
    await expect(open(withHeader(sealed, (h) => { h.kdf.i = 0; }), 'pw')).rejects.toThrow(/iterations out of range/);
    await expect(open(withHeader(sealed, (h) => { h.kdf.s = 'AAAA'; }), 'pw')).rejects.toThrow(/salt is missing or too short/);
    await expect(open(withHeader(sealed, (h) => { h.iv = toBase64Url(new Uint8Array(8)); }), 'pw')).rejects.toThrow(/iv must be 12 bytes/);
  });

  it('stops at the nonce budget instead of drifting toward a collision', async () => {
    setNonceBudget(2);

    const a = await seal('one', 'pw', { ...quick, kid: 'budget' });
    const b = await seal('two', 'pw', { ...quick, kid: 'budget' });
    expect(a).not.toBe(b);
    expect(nonceUsage().budget).toBe(2);

    await expect(seal('three', 'pw', { ...quick, kid: 'budget' })).rejects.toThrow(/nonce budget exhausted/);
  });

  it('refuses anything that is not an envelope', async () => {
    for (const bad of ['', 'nonsense', 'enc.v1.abc.def', 'enc.v2.', 'enc.v2.only-one-part', 'enc.v2.!!!.???']) {
      await expect(open(bad, 'pw'), bad).rejects.toThrow(/encrypt:/);
    }
  });

  it('does not mistake the legacy blob for an envelope', async () => {
    const legacy = await encrypt('old data', 'pw');
    expect(legacy.startsWith(PREFIX)).toBe(false);
    await expect(open(legacy, 'pw')).rejects.toThrow(/not an envelope/);
  });
});
