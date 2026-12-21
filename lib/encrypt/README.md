# @creadev.org/encrypt

> Hashing and symmetric ciphers behind one API.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/encrypt/) · [npm](https://www.npmjs.com/package/@creadev.org/encrypt) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/encrypt)

[![npm](https://img.shields.io/npm/v/@creadev.org/encrypt)](https://www.npmjs.com/package/@creadev.org/encrypt)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/encrypt
```

## Usage

```typescript
import { generateId, generateToken, hash, encrypt, decrypt } from '@creadev.org/encrypt';

const id = generateId();
const token = generateToken();
const hashed = await hash('password');
const encrypted = await encrypt(data, key);
const decrypted = await decrypt(encrypted, key);
```

## Envelopes

`encrypt`/`decrypt` write `salt | iv | ciphertext` and nothing else. That is
enough to decrypt and not enough to evolve, so anything you must read later
should be sealed instead:

```typescript
import { seal, open, inspectEnvelope } from '@creadev.org/encrypt';

const envelope = await seal('secret', 'password', { kid: 'k1', aad: 'tenant:acme' });
// enc.v2.<header>.<ciphertext>

const plaintext = await open(envelope, { keys: { k1: 'password' }, aad: 'tenant:acme' });
const header = inspectEnvelope(envelope); // { v: 2, alg, kid, kdf, iv, aad }
```

The envelope is `enc.v2.<header>.<ciphertext>`, both parts base64url. The header
carries the version, the algorithm, the key id, the IV and the KDF parameters it
was made with - so raising the work factor later does not orphan yesterday's
data. The header is authenticated as AES-GCM additional data: flipping a byte in
it fails decryption instead of changing how decryption is attempted.

| Concern | Behaviour |
|---|---|
| Rotation | seal with `kid: 'k2'`; open with a ring `{ k1: old, k2: new }` until everything is re-sealed |
| Wrong password, tampered header, tampered body | one message, `did not authenticate` - telling them apart is an oracle |
| AAD | caller context bound into the tag; a mismatch is refused before deriving |
| Hostile header | unknown fields, unknown versions, out-of-range work factors and short salts are refused, not ignored |
| Nonces | a per-key budget (default 2^31 per process) stops long-lived processes drifting toward a 96-bit collision; `setNonceBudget` lowers it, `nonceUsage()` reports it |

`seal`/`open` are additive: the original `encrypt`/`decrypt` format is
unchanged, and `open` refuses a legacy blob rather than guessing.

## API

| Function | Description |
|----------|-------------|
| `generateId()` | Generate unique ID |
| `generateToken()` | Generate secure token |
| `hash(data)` | Hash data |
| `encrypt(data, key)` | Encrypt data |
| `decrypt(data, key)` | Decrypt data (legacy format) |
| `seal(data, password, options)` | Seal into a versioned envelope |
| `open(envelope, keys \| password)` | Open an envelope, by key id |
| `inspectEnvelope(envelope)` | Read a header without decrypting |
| `setNonceBudget(max)` / `nonceUsage()` | Guard rail for the per-key nonce budget |

## License

MIT
