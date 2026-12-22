/**
 * Redaction: the last thing that happens before a value leaves the process.
 *
 * A logger is the one place where arbitrary values cross a boundary - to a
 * terminal, a file, a log drain, a third party. `AGENTS.md` says never log
 * secrets, tokens or usernames, and a rule nobody can enforce is a wish. This
 * module is the enforcement: every string, key and `Error` in a log entry passes
 * through it.
 *
 * Two mechanisms, because secrets arrive two ways:
 *
 * - **By key.** `{ password }`, `{ authorization }`, `{ clientSecret }` - the
 *   value is secret because of where it sits. Keys are normalised (lowercased,
 *   punctuation dropped) and compared against a list plus a set of stems, so
 *   `X-Api-Key`, `api_key` and `apiKey` are one key.
 * - **By shape.** A token pasted into a message, a credential in a URL, a
 *   `?token=` in a query string - the value is secret because of what it looks
 *   like, wherever it sits.
 *
 * Deliberate failure direction: **over-redaction**. `tokenCount` is redacted and
 * that is a cost worth paying; a leaked token cannot be un-leaked by reading the
 * log more carefully. The escape hatch is `allow`, and it is per key and exact.
 *
 * This module never throws. A logger that dies on a hostile object is a denial
 * of service with a friendly name, so a value it cannot read becomes
 * `[unreadable]` and a value it cannot walk becomes `[unserialisable]`.
 */

/** What a redacted value is replaced with. One spelling, so a grep finds every one. */
export const REDACTED = '[redacted]';

export interface RedactOptions {
  /** Extra keys to redact. Matched like the defaults: normalised, and by stem. */
  keys?: readonly string[];
  /** Keys to let through even though a default would redact them. Exact, normalised. */
  allow?: readonly string[];
  /** How deep to walk before replacing a subtree. Default 6. */
  maxDepth?: number;
  /** How many array entries to keep before summarising the rest. Default 50. */
  maxArray?: number;
  /** How many characters of a string to keep. Default 2000. */
  maxString?: number;
}

const DEFAULT_MAX_DEPTH = 6;
const DEFAULT_MAX_ARRAY = 50;
const DEFAULT_MAX_STRING = 2000;

/**
 * Keys redacted as a whole: the value is a credential or a session by name.
 * Normalised, so the list is written the way a developer would say it.
 */
const EXACT_KEYS: readonly string[] = [
  'authorization',
  'proxyauthorization',
  'cookie',
  'setcookie',
  'session',
  'sessionid',
  'sessionkey',
  'apikey',
  'xapikey',
  'privatekey',
  'secretkey',
  'accesskey',
  'secretaccesskey',
  'credential',
  'credentials',
  'signature',
  'sig',
  'cardnumber',
  'cardno',
  'cvc',
  'cvv',
  'ssn',
  'password',
  'passwd',
  'pwd',
];

/**
 * Stems redacted wherever they appear inside a key: `db_password`,
 * `userToken`, `awsSecretAccessKey`. Broader than the exact list on purpose -
 * a false positive costs a field in a log line, a false negative costs a
 * credential.
 */
const KEY_STEMS: readonly string[] = [
  'password',
  'passwd',
  'secret',
  'token',
  'apikey',
  'privatekey',
  'credential',
  'authorization',
  'bearer',
];

/** The normalised form of a key: lowercase, punctuation and spacing removed. */
function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Is this key's value secret by name?
 *
 * Exported because a caller with its own serialiser needs the same answer this
 * module gives, rather than a second list that drifts from this one.
 */
export function isSecretKey(key: string, options: RedactOptions = {}): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return false;

  const allowed = new Set((options.allow ?? []).map(normalizeKey));
  if (allowed.has(normalized)) return false;

  const exact = new Set([...EXACT_KEYS, ...(options.keys ?? []).map(normalizeKey)]);
  if (exact.has(normalized)) return true;

  const stems = [...KEY_STEMS, ...(options.keys ?? []).map(normalizeKey)];
  return stems.some((stem) => stem.length > 0 && normalized.includes(stem));
}

/**
 * Patterns for secrets that are secret by shape, wherever they sit.
 *
 * Ordered: the scheme patterns (`Bearer ...`) run before the bare-token ones so
 * `Bearer eyJ...` becomes `Bearer [redacted]` rather than a half-redacted line.
 */
const VALUE_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // An auth scheme and its credential: `Bearer abc`, `Basic dXNlcg==`.
  [/\b(Bearer|Basic|Digest|Token)\s+[A-Za-z0-9._~+/=-]{4,}/gi, `$1 ${REDACTED}`],
  // JSON Web Tokens: three base64url segments, the first always `eyJ`.
  [/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g, REDACTED],
  // GitHub: personal, OAuth, user, server, refresh, and the fine-grained form.
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{10,}/g, REDACTED],
  // Stripe secret, restricted and publishable keys, and webhook signing secrets.
  [/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{6,}/g, REDACTED],
  [/\bwhsec_[A-Za-z0-9]{6,}/g, REDACTED],
  // AWS access key ids. The secret key has no prefix, so it is only caught by key.
  [/\bAKIA[0-9A-Z]{16}\b/g, REDACTED],
  // Slack tokens: bot, user, app, refresh, legacy.
  [/\bxox[abposr]-[A-Za-z0-9-]{5,}/g, REDACTED],
  // Credentials in a URL: `postgres://user:pass@host` keeps the shape, loses the secret.
  [
    /\b(https?|postgres|postgresql|mysql|redis|rediss|mongodb|amqp|amqps):\/\/[^\s/@:]+:[^\s/@]+@/gi,
    `$1://${REDACTED}@`,
  ],
  // Sensitive query parameters: `?token=...`, `&api_key=...`, `?sig=...`.
  [
    /([?&](?:access_token|refresh_token|id_token|token|api_key|apikey|key|secret|password|sig|signature|auth)=)[^&\s"'#]+/gi,
    `$1${REDACTED}`,
  ],
];

/**
 * Redact the secrets in a string, and leave the rest of it alone.
 *
 * `maxString` truncation happens after the patterns, so a truncated string can
 * never end mid-secret in a way that leaves the head of one behind.
 */
export function redactString(value: string, options: RedactOptions = {}): string {
  const maxString = options.maxString ?? DEFAULT_MAX_STRING;
  let out = value;

  for (const [pattern, replacement] of VALUE_PATTERNS) {
    out = out.replace(pattern, replacement);
  }

  if (out.length > maxString) {
    out = `${out.slice(0, maxString)}...[${value.length - maxString} chars cut]`;
  }
  return out;
}

/** A `LogEntry`-shaped view of an error: name, message, stack, and any code. */
export interface SerialisedError {
  name: string;
  message: string;
  stack?: string;
  code?: string;
}

/** Turn an error into a plain object with its strings redacted. */
export function serialiseError(error: Error, options: RedactOptions = {}): SerialisedError {
  const out: SerialisedError = {
    name: error.name || 'Error',
    message: redactString(error.message ?? '', options),
  };
  if (error.stack) out.stack = redactString(error.stack, options);

  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' || typeof code === 'number') out.code = String(code);

  return out;
}

const UNREADABLE = '[unreadable]';
const UNSERIALISABLE = '[unserialisable]';
const CIRCULAR = '[circular]';

/**
 * Redact a value, deeply, and return something JSON-safe.
 *
 * The walk is bounded three ways - depth, array length, string length - because
 * a log line is a summary and a hostile or merely large object is not allowed to
 * become an outage. A cycle becomes `[circular]`, a getter that throws becomes
 * `[unreadable]`, and anything the walk cannot handle becomes `[unserialisable]`.
 */
export function redact(value: unknown, options: RedactOptions = {}): unknown {
  try {
    return walk(value, options, 0, new Set<object>());
  } catch {
    return UNSERIALISABLE;
  }
}

function walk(value: unknown, options: RedactOptions, depth: number, seen: Set<object>): unknown {
  if (value === null || value === undefined) return value;

  switch (typeof value) {
    case 'string':
      return redactString(value, options);
    case 'number':
      return Number.isFinite(value) ? value : String(value);
    case 'boolean':
      return value;
    case 'bigint':
      return `${value.toString()}n`;
    case 'symbol':
      return value.toString();
    case 'function':
      return '[function]';
    default:
      break;
  }

  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (depth >= maxDepth) return '[max depth]';

  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (value instanceof Error) return serialiseError(value, options);

  const object = value as object;

  if (seen.has(object)) return CIRCULAR;
  seen.add(object);

  try {
    if (Array.isArray(value)) {
      const maxArray = options.maxArray ?? DEFAULT_MAX_ARRAY;
      const kept = value.slice(0, maxArray).map((item) => walk(item, options, depth + 1, seen));
      if (value.length > maxArray) kept.push(`[+${value.length - maxArray} more]`);
      return kept;
    }

    if (value instanceof Set) {
      return walk(Array.from(value), options, depth, seen);
    }

    if (value instanceof Map) {
      const out: Record<string, unknown> = {};
      for (const [key, item] of value) {
        const name = typeof key === 'string' ? key : String(key);
        out[name] = isSecretKey(name, options) ? REDACTED : walk(item, options, depth + 1, seen);
      }
      return out;
    }

    const out: Record<string, unknown> = {};
    for (const key of Object.keys(object)) {
      if (isSecretKey(key, options)) {
        out[key] = REDACTED;
        continue;
      }
      try {
        out[key] = walk((object as Record<string, unknown>)[key], options, depth + 1, seen);
      } catch {
        // A getter that throws is a value this logger cannot read; it is not a
        // reason to lose the rest of the entry.
        out[key] = UNREADABLE;
      }
    }
    return out;
  } finally {
    seen.delete(object);
  }
}
