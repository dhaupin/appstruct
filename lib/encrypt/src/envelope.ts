/**
 * A versioned ciphertext envelope.
 *
 * `encrypt()` writes `salt | iv | ciphertext` and nothing else, which is enough
 * to decrypt and not enough to evolve: no version to branch on, no key id to
 * rotate, no KDF parameters to keep a raised iteration count readable, and no
 * authenticated header. This module is the format that can age.
 *
 * Linearised on the wire as `enc.v2.<header>.<ciphertext>`, both base64url. The
 * header is authenticated as AES-GCM additional data, so flipping a byte in it
 * fails decryption rather than changing how decryption is attempted.
 */

// ============================================================================
// CONFIG
// ============================================================================

const PREFIX = 'enc.v2.';
const VERSION = 2;
const ALGORITHM = 'AES-GCM';
const KDF = 'PBKDF2';
const KDF_HASH = 'SHA-256';
const SALT_LENGTH = 16;
const IV_LENGTH = 12;

/** OWASP's PBKDF2-HMAC-SHA256 floor for 2023; new envelopes use it by default. */
export const DEFAULT_ITERATIONS = 210_000;

/** An attacker-supplied header can ask for any work factor; refuse a silly one. */
const MIN_ITERATIONS = 1;
const MAX_ITERATIONS = 10_000_000;

/**
 * Random 96-bit nonces collide with probability ~n^2 / 2^97. A per-key budget
 * keeps a long-lived process well inside the safe region. It counts this
 * process only: it is a guard rail, not a ledger.
 */
const DEFAULT_NONCE_BUDGET = 2 ** 31;

// ============================================================================
// TYPES
// ============================================================================

export interface EnvelopeHeader {
  v: number;
  alg: string;
  kid: string;
  kdf: { n: string; h: string; i: number; s: string };
  iv: string;
  aad?: string;
}

export interface SealOptions {
  /** Key id recorded in the header; the opener picks the password by it. */
  kid?: string;
  /** PBKDF2 work factor for this envelope. Recorded, so raising it is safe. */
  iterations?: number;
  /** Context bound into the tag, e.g. a tenant or a row id. */
  aad?: string;
  /** Test seam: fixed IV. Never pass this in production. */
  iv?: Uint8Array;
}

export interface OpenOptions {
  /** kid -> password. Keep retired keys listed until their data is re-sealed. */
  keys: Record<string, string>;
  /** Must equal what was sealed, or the tag fails. */
  aad?: string;
}

// ============================================================================
// BYTES
// ============================================================================

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// btoa throws on a spread of a large array, so the conversion is chunked.
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new Error('encrypt: envelope part is not base64url');
  }
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const random = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
};

// ============================================================================
// HEADER
// ============================================================================

// Every field the tag covers. Changing this list is a version bump.
function canonical(header: EnvelopeHeader): Uint8Array {
  return encoder.encode(
    [header.v, header.alg, header.kid, header.kdf.n, header.kdf.h, header.kdf.i, header.kdf.s, header.iv, header.aad ?? ''].join('|'),
  );
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const KID = /^[A-Za-z0-9._-]{1,64}$/;

function readHeader(raw: unknown): EnvelopeHeader {
  if (!isObject(raw)) throw new Error('encrypt: envelope header is not an object');

  const allowed = new Set(['v', 'alg', 'kid', 'kdf', 'iv', 'aad']);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new Error(`encrypt: unknown header field "${key}"`);
  }

  if (raw.v !== VERSION) {
    throw new Error(`encrypt: unsupported envelope version ${String(raw.v)}; this build reads v${VERSION}`);
  }
  if (raw.alg !== ALGORITHM) throw new Error(`encrypt: unsupported algorithm ${String(raw.alg)}`);
  if (typeof raw.kid !== 'string' || !KID.test(raw.kid)) throw new Error('encrypt: envelope kid is not a key id');
  if (!isObject(raw.kdf)) throw new Error('encrypt: envelope has no kdf block');

  const kdf = raw.kdf;
  if (kdf.n !== KDF) throw new Error(`encrypt: unsupported kdf ${String(kdf.n)}`);
  if (kdf.h !== KDF_HASH) throw new Error(`encrypt: unsupported kdf hash ${String(kdf.h)}`);
  if (typeof kdf.i !== 'number' || !Number.isInteger(kdf.i) || kdf.i < MIN_ITERATIONS || kdf.i > MAX_ITERATIONS) {
    throw new Error(`encrypt: kdf iterations out of range (${String(kdf.i)})`);
  }
  if (typeof kdf.s !== 'string' || fromBase64Url(kdf.s).length < SALT_LENGTH) {
    throw new Error('encrypt: kdf salt is missing or too short');
  }
  if (typeof raw.iv !== 'string' || fromBase64Url(raw.iv).length !== IV_LENGTH) {
    throw new Error(`encrypt: iv must be ${IV_LENGTH} bytes`);
  }
  if (raw.aad !== undefined && typeof raw.aad !== 'string') throw new Error('encrypt: aad is not a string');

  return {
    v: VERSION,
    alg: ALGORITHM,
    kid: raw.kid,
    kdf: { n: KDF, h: KDF_HASH, i: kdf.i, s: kdf.s },
    iv: raw.iv,
    ...(raw.aad === undefined ? {} : { aad: raw.aad }),
  };
}

// ============================================================================
// NONCE BUDGET
// ============================================================================

const sealed = new Map<string, number>();
let nonceBudget = DEFAULT_NONCE_BUDGET;

/** Lower the budget. Fleet configuration, and the only way to test the guard. */
export function setNonceBudget(max: number): void {
  if (!Number.isInteger(max) || max < 1) throw new Error('encrypt: nonce budget must be a positive integer');
  nonceBudget = max;
}

/** How many envelopes this process has sealed per key id. */
export function nonceUsage(): Record<string, number> {
  return Object.fromEntries(sealed);
}

// ============================================================================
// SEAL / OPEN
// ============================================================================

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), KDF, false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: KDF, salt: salt as unknown as BufferSource, iterations, hash: KDF_HASH },
    material,
    { name: ALGORITHM, length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Seal a plaintext into a versioned, self-describing envelope. */
export async function seal(plaintext: string, password: string, options: SealOptions = {}): Promise<string> {
  const kid = options.kid ?? 'k1';
  if (!KID.test(kid)) throw new Error(`encrypt: "${kid}" is not a key id`);
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error(`encrypt: iterations must be an integer in [${MIN_ITERATIONS}, ${MAX_ITERATIONS}]`);
  }

  const count = (sealed.get(kid) ?? 0) + 1;
  if (count > nonceBudget) {
    throw new Error(`encrypt: nonce budget exhausted for key "${kid}" (${nonceBudget} envelopes); rotate the key`);
  }

  const salt = random(SALT_LENGTH);
  const iv = options.iv ?? random(IV_LENGTH);
  if (iv.length !== IV_LENGTH) throw new Error(`encrypt: iv must be ${IV_LENGTH} bytes`);

  const header: EnvelopeHeader = {
    v: VERSION,
    alg: ALGORITHM,
    kid,
    kdf: { n: KDF, h: KDF_HASH, i: iterations, s: toBase64Url(salt) },
    iv: toBase64Url(iv),
    ...(options.aad === undefined ? {} : { aad: options.aad }),
  };

  const key = await derive(password, salt, iterations);
  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv: iv as unknown as BufferSource, additionalData: canonical(header) as unknown as BufferSource },
    key,
    encoder.encode(plaintext),
  );

  sealed.set(kid, count);
  return `${PREFIX}${toBase64Url(encoder.encode(JSON.stringify(header)))}.${toBase64Url(new Uint8Array(ciphertext))}`;
}

/** Open an envelope. A password string is used for whatever kid the envelope names. */
export async function open(envelope: string, options: OpenOptions | string): Promise<string> {
  const { header, ciphertext } = parse(envelope);
  const keys = typeof options === 'string' ? { [header.kid]: options } : options.keys;
  const password = keys?.[header.kid];
  if (typeof password !== 'string' || password === '') {
    throw new Error(`encrypt: no password for key "${header.kid}"; keep retired keys in the ring until re-sealed`);
  }

  const aad = typeof options === 'string' ? undefined : options.aad;
  if ((header.aad ?? undefined) !== (aad ?? undefined)) {
    throw new Error('encrypt: aad does not match the envelope');
  }

  const key = await derive(password, fromBase64Url(header.kdf.s), header.kdf.i);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: ALGORITHM, iv: fromBase64Url(header.iv) as unknown as BufferSource, additionalData: canonical(header) as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource,
    );
  } catch {
    // Same message for a wrong password, a tampered header and a tampered body:
    // telling them apart is an oracle.
    throw new Error('encrypt: envelope did not authenticate');
  }
  return decoder.decode(plaintext);
}

/** Read an envelope's header without decrypting it. No secrets live here. */
export function inspectEnvelope(envelope: string): EnvelopeHeader {
  return parse(envelope).header;
}

function parse(envelope: string): { header: EnvelopeHeader; ciphertext: Uint8Array } {
  if (typeof envelope !== 'string' || !envelope.startsWith(PREFIX)) {
    throw new Error(`encrypt: not an envelope (expected "${PREFIX}...")`);
  }
  const parts = envelope.slice(PREFIX.length).split('.');
  if (parts.length !== 2) throw new Error('encrypt: envelope needs a header and a ciphertext');

  let header: EnvelopeHeader;
  try {
    header = readHeader(JSON.parse(decoder.decode(fromBase64Url(parts[0]))));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('encrypt: envelope header is not JSON');
    throw error;
  }

  const ciphertext = fromBase64Url(parts[1]);
  if (ciphertext.length === 0) throw new Error('encrypt: envelope has no ciphertext');
  return { header, ciphertext };
}
