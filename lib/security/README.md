# @creadev.org/security

> Sanitizers, firewall, rate limiting, CORS, CSP and validation.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/security/) · [npm](https://www.npmjs.com/package/@creadev.org/security) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/security)

[![npm](https://img.shields.io/npm/v/@creadev.org/security)](https://www.npmjs.com/package/@creadev.org/security)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

## Docs

The docs site is [docs.creadev.org/appstruct/security](https://docs.creadev.org/appstruct/security/).
Each page is also readable in the repo:

- [Trust model](./docs/trust-model.md)
- [Firewall](./docs/firewall.md)
- [Sanitizers](./docs/sanitize.md)
- [Rate limiting](./docs/rate-limit.md)
- [CORS](./docs/cors.md)
- [Validation](./docs/validation.md)
- [Pattern safety](./docs/regex-safety.md)

## Install

```bash
npm install @creadev.org/security
```

## Usage

### Rate Limiting

```typescript
import { RateLimiter } from '@creadev.org/security';

const limiter = new RateLimiter({ maxRequests: 30, windowMs: 60000 });

// Check if request is allowed
const result = limiter.check('user-id');
if (!result.allowed) {
  console.log(`Retry after ${result.retryAfter}ms`);
}
```

### Firewall (Input Validation)

```typescript
import { firewall, createFirewall } from '@creadev.org/security';

// Use default firewall instance
const result = firewall.process(userInput, { type: 'text' });
if (!result.safe) {
  console.log('Input blocked:', result.threats);
}

// Or create custom firewall
const custom = createFirewall({ 
  threatAction: 'log',
  logLevel: 'debug' 
});
const customResult = custom.process(userInput, { type: 'html' });
```

### Input Sanitization

```typescript
import { sanitizePath, sanitizeUrl, sanitizeFilename } from '@creadev.org/security';

sanitizePath('../../etc/passwd');  // null (blocked)
sanitizeUrl('javascript:alert(1)');    // null (blocked)
sanitizeFilename('my file.txt');       // 'my-file.txt' (safe)
```

### Validators

```typescript
import { secureValidators, securityConfig } from '@creadev.org/security';

// Check format
secureValidators.email('test@example.com'); // { valid: true }
secureValidators.uuid('550e8400-…');         // { valid: true }
secureValidators.positiveInt('42');           // { valid: true }

// Get security config
securityConfig.isEnabled();    // true
securityConfig.getLogLevel();  // 'warn'
securityConfig.getStatus();    // { enabled, logLevel, … }
```

### Pattern Safety

```typescript
import { compilePattern, globToRegExp, isSafePattern } from '@creadev.org/security/regex-safety';

compilePattern('^v\\d+\\.\\d+$');   // ok
compilePattern('(a+)+$');             // throws: NESTED_QUANTIFIER
isSafePattern('(a|aa)+');             // false
globToRegExp('myorg/*');              // linear by construction
```

An operator-supplied pattern that backtracks exponentially blocks the event
loop, so there is no timeout that helps. These refuse the shape at load and
name the rule. `{ unsafe: true }` opts into a slow pattern knowingly; it never
opts into an unbounded or unparseable one.

## API

### Rate Limiter

| Method | Description |
|-------|-------------|
| `new RateLimiter(opts)` | Per-process limiter with `maxRequests`, `windowMs`, `cleanupIntervalMs` |
| `createRateLimiter(opts)` | Same policy over a `RateLimitStore`, for edge and multi-instance |
| `memoryRateLimitStore()` | Reference store: one process, or a test |
| `limiter.check(key)` | Check if request allowed, returns `{ allowed, remaining, retryAfter }` |
| `limiter.reset(key)` | Reset limiter for key |
| `limiter.resetAll()` | Reset all limiters |

### Firewall

| Method | Description |
|-------|-------------|
| `firewall.process(input, opts)` | Process input, returns `FirewallResult` |
| `createFirewall(config?)` | Create custom firewall instance |
| `isAreaActive(area)` | Check if area is active |

### FirewallResult

```typescript
interface FirewallResult {
  safe: boolean;
  original: string;
  sanitized: string;
  threats: Threat[];
  firewallEnabled: boolean;
  whitelisted: boolean;
  action: 'allowed' | 'blocked' | 'sanitized' | 'log';
  meta: { processedAt, inputLength, outputLength, truncated, area? };
}
```

### Validators

| Function | Description |
|----------|-------------|
| `secureValidators.email(input)` | Validate email format |
| `secureValidators.url(input)` | Validate URL format |
| `secureValidators.uuid(input)` | Validate UUID format |
| `secureValidators.filename(input)` | Validate filename (no path traversal) |
| `secureValidators.positiveInt(input)` | Validate positive integer |

### Pattern Safety

| Function | Description |
|----------|-------------|
| `validatePattern(src, opts?)` | `{ source, rules, unsafe, regex }`, or throws `UnsafePatternError` |
| `compilePattern(src, flags?, opts?)` | A `RegExp` from a pattern that passed |
| `isSafePattern(src, opts?)` | Predicate form, `false` instead of a throw |
| `globToRegExp(glob, opts?)` | Anchored regex; every metacharacter escaped first |
| `validateFilterExpression(expr)` | Validates the globs inside `glob(path, "a/*")` |

`UnsafePatternError` carries `rule` (the finding that decided) and `rules`
(every finding), plus `code: 'INPUT_VALIDATION_FAILED'`. Ceilings:
`MAX_PATTERN_LENGTH` 512, `MAX_GLOB_LENGTH` 256, `MAX_REPEAT` 10000.

## Types

```typescript
import type { 
  Threat, 
  ThreatLevel, 
  ThreatCategory,
  InputType,
  FirewallConfig,
  FirewallResult,
} from '@creadev.org/security';
```

## License

MIT
