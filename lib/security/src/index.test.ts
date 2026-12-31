import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  RateLimiter, sanitizePath, sanitizeRepoName, sanitizeUrl, sanitizeFilename, sanitizeHtml,
  sanitizeInput, sanitize, sanitizeText, createWaf, firewall, secureValidators, securityConfig, isAreaActive,
  createFirewall, buildCorsHeaders, throttle, rafThrottle, validateFilePath, validateBranchName, validateRepoFullName, getCsp,
  validatePattern, compilePattern, isSafePattern, globToRegExp, validateFilterExpression,
  UnsafePatternError, MAX_PATTERN_LENGTH, MAX_GLOB_LENGTH,
} from '../src/index';

describe('RateLimiter', () => {
  let limiter: RateLimiter;

  beforeEach(() => {
    limiter = new RateLimiter({ maxRequests: 3, windowMs: 1000, cleanupIntervalMs: 5000 });
  });

  it('allows requests under limit', () => {
    const result = limiter.check('user-1');
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(2);
  });

  it('tracks remaining requests', () => {
    limiter.check('user-1');
    limiter.check('user-1');
    const result = limiter.check('user-1');
    expect(result.remaining).toBe(0);
  });

  it('blocks when limit exceeded', () => {
    limiter.check('user-1');
    limiter.check('user-1');
    limiter.check('user-1');
    const result = limiter.check('user-1');
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('tracks per key separately', () => {
    limiter.check('user-1');
    limiter.check('user-1');
    limiter.check('user-1');
    const r1 = limiter.check('user-1');
    const r2 = limiter.check('user-2');
    expect(r1.allowed).toBe(false);
    expect(r2.allowed).toBe(true);
  });

  it('resets after window expiry', async () => {
    const l = new RateLimiter({ maxRequests: 1, windowMs: 50 });
    l.check('user-1');
    expect(l.check('user-1').allowed).toBe(false);
    await new Promise(r => setTimeout(r, 60));
    expect(l.check('user-1').allowed).toBe(true);
  });

  it('reset removes limit for key', () => {
    limiter.check('user-1');
    limiter.check('user-1');
    limiter.check('user-1');
    limiter.reset('user-1');
    expect(limiter.check('user-1').allowed).toBe(true);
  });

  it('returns correct remaining count', () => {
    limiter.check('user-1');
    expect(limiter.remaining('user-1')).toBe(2);
  });
});

describe('sanitizePath', () => {
  it('allows safe relative paths', () => {
    expect(sanitizePath('my-project')).toBe('my-project');
    expect(sanitizePath('src/components/Button.tsx')).toBe('src/components/Button.tsx');
    expect(sanitizePath('./config/app.json')).toBe('./config/app.json');
  });

  it('blocks parent traversal', () => {
    expect(sanitizePath('../etc/passwd')).toBe(null);
    expect(sanitizePath('../../.env')).toBe(null);
    expect(sanitizePath('foo/../../../bar')).toBe(null);
  });

  it('blocks absolute paths', () => {
    expect(sanitizePath('/etc/passwd')).toBe(null);
    expect(sanitizePath('/home/user')).toBe(null);
  });

  it('blocks Windows drives', () => {
    expect(sanitizePath('C:\\Windows')).toBe(null);
    expect(sanitizePath('D:/data')).toBe(null);
  });

  it('blocks invalid characters', () => {
    expect(sanitizePath('foo|bar')).toBe(null);
    expect(sanitizePath('foo$bar')).toBe(null);
    expect(sanitizePath('foo\nbar')).toBe(null);
  });

  it('returns null for empty/null input', () => {
    expect(sanitizePath('')).toBe(null);
    expect(sanitizePath(null as any)).toBe(null);
    expect(sanitizePath(undefined as any)).toBe(null);
  });
});

describe('sanitizeRepoName', () => {
  it('allows valid repo names', () => {
    expect(sanitizeRepoName('my-repo')).toBe('my-repo');
    expect(sanitizeRepoName('threadforge')).toBe('threadforge');
    expect(sanitizeRepoName('prefix-suffix')).toBe('prefix-suffix');
    expect(sanitizeRepoName('prefix_suffix')).toBe('prefix_suffix');
    expect(sanitizeRepoName('repo.name')).toBe('repo.name');
  });

  it('blocks invalid names', () => {
    expect(sanitizeRepoName('my repo')).toBe(null);
    expect(sanitizeRepoName('my/repo')).toBe(null);
    expect(sanitizeRepoName('../repo')).toBe(null);
  });

  it('blocks too long names', () => {
    expect(sanitizeRepoName('a'.repeat(101))).toBe(null);
    expect(sanitizeRepoName('a'.repeat(100))).toBe('a'.repeat(100));
  });
});

describe('createWaf', () => {
  it('allows safe requests', () => {
    const waf = createWaf();
    const result = waf.checkQuery('search=test');
    expect(result.allowed).toBe(true);
  });

  it('blocks XSS patterns', () => {
    const waf = createWaf();
    expect(waf.checkQuery('<script>alert(1)</script>').allowed).toBe(false);
    expect(waf.checkQuery('javascript:alert(1)').allowed).toBe(false);
  });

  it('blocks SQL patterns', () => {
    const waf = createWaf();
    expect(waf.checkQuery('id=1 UNION SELECT').allowed).toBe(false);
    expect(waf.checkQuery('id=1; DROP TABLE').allowed).toBe(false);
  });

  it('checks body size', () => {
    const waf = createWaf({ maxBodySize: 100 });
    expect(waf.checkBodySize({ 'content-length': '50' })).toBe(true);
    expect(waf.checkBodySize({ 'content-length': '200' })).toBe(false);
  });
});
describe('firewall', () => {
  it('processes input and detects threats', () => {
    const result = firewall.process('<script>alert(1)</script>');
    expect(result.safe).toBe(false);
    expect(result.threats.length).toBeGreaterThan(0);
  });
  
  it('allows clean input', () => {
    const result = firewall.process('hello world');
    expect(result.safe).toBe(true);
  });
  
  it('returns full result fields', () => {
    const result = firewall.process('test');
    expect(result.original).toBe('test');
    expect(result.firewallEnabled).toBe(true);
    expect(result.whitelisted).toBe(false);
    expect(result.meta).toBeDefined();
    expect(result.action).toBeDefined();
  });
  
  it('supports area option', () => {
    const result = firewall.process('test', { area: 'input' });
    expect(result.meta.area).toBe('input');
  });
});

describe('secureValidators', () => {
  it('validates email', () => {
    expect(secureValidators.email('test@example.com').valid).toBe(true);
    expect(secureValidators.email('invalid').valid).toBe(false);
  });
  
  it('validates uuid', () => {
    expect(secureValidators.uuid('550e8400-e29b-41d4-a716-446655440000').valid).toBe(true);
    expect(secureValidators.uuid('invalid').valid).toBe(false);
  });
  
  it('validates positiveInt', () => {
    expect(secureValidators.positiveInt('42').valid).toBe(true);
    expect(secureValidators.positiveInt('-5').valid).toBe(false);
    expect(secureValidators.positiveInt('0').valid).toBe(false);
  });
});

describe('securityConfig', () => {
  it('returns status', () => {
    const status = securityConfig.getStatus();
    expect(status.enabled).toBe(true);
    expect(status.logLevel).toBeDefined();
    expect(status.threatAction).toBeDefined();
  });
  
  it('can set and reset config', () => {
    securityConfig.setConfig({ logLevel: 'debug' });
    expect(securityConfig.getLogLevel()).toBe('debug');
    securityConfig.resetConfig();
    expect(securityConfig.getLogLevel()).toBe('warn');
  });
});

describe('isAreaActive', () => {
  it('checks area active', () => {
    expect(isAreaActive('input')).toBe(true);
    expect(isAreaActive('comment')).toBe(true);
  });
});

describe('sanitization edge cases', () => {
  it('handles empty input', () => {
    expect(firewall.process('').safe).toBe(true);
  });
  
  it('handles non-string input', () => {
    expect(firewall.process(123).sanitized).toBe('123');
    // null/undefined become empty after processing
    expect(firewall.process(null as any).sanitized).toBe('');
    expect(firewall.process(undefined).sanitized).toBe('');
  });
  
  it('handles maxLength option', () => {
    const result = firewall.process('hello world', { maxLength: 5 });
    expect(result.sanitized).toBe('hello');
    expect(result.meta.truncated).toBe(true);
  });
});

describe('createFirewall custom', () => {
  it('creates with custom config', () => {
    const fw = createFirewall({ logLevel: 'debug', threatAction: 'log' });
    const r = fw.process('<script>alert(1)</script>');
    expect(r.action).toBe('log'); // logs attack instead of blocking
  });
  
  it('supports whitelist', () => {
    const fw = createFirewall({ whitelist: ['allowed content'] });
    const r = fw.process('allowed content', { type: 'text' });
    expect(r.whitelisted).toBe(true);
  });

  it('does not whitelist a substring', () => {
    const fw = createFirewall({ whitelist: ['allowed'] });
    const r = fw.process('allowed<script>alert(1)</script>', { type: 'text' });
    expect(r.whitelisted).toBe(false);
    expect(r.safe).toBe(false);
  });
  
  it('has isSafe method', () => {
    const fw = createFirewall({});
    expect(fw.isSafe('hello')).toBe(true);
    expect(fw.isSafe('<script>')).toBe(false);
  });
});

describe('security regressions', () => {
  it('blocks dangerous URL protocols', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeUrl('//evil.example')).toBeNull();
    expect(sanitizeUrl('java\nscript:alert(1)')).toBeNull();
    expect(sanitizeUrl('/\t/evil.example')).toBeNull();
    expect(sanitizeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(sanitizeUrl('/relative/path')).toBe('/relative/path');
    expect(sanitizeUrl('mailto:test@example.com')).toBe('mailto:test@example.com');
  });

  it('keeps only the basename of filenames', () => {
    expect(sanitizeFilename('my file.txt')).toBe('my-file.txt');
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('..\\..\\windows\\system32')).toBe('system32');
    expect(sanitizeFilename('.env')).toBe('env');
    expect(sanitizeFilename('..')).toBe('');
  });

  it('strips handlers and dangerous URLs in the HTML fallback', () => {
    expect(sanitizeHtml('<img src=x onerror=alert(1)>')).not.toContain('onerror');
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript:');
    expect(sanitizeHtml('<script>alert(1)</script>')).not.toContain('<script');
  });

  it('reads an attribute value the way a browser does before judging it', () => {
    // A newline or a numeric reference inside the scheme is javascript: to a
    // browser, so it has to be javascript: to the fallback too.
    for (const href of ['java\nscript:alert(1)', 'java\tscript:alert(1)', 'jav&#x09;ascript:alert(1)', '&#106;avascript:alert(1)', 'JaVaScRiPt:alert(1)']) {
      const out = sanitizeHtml(`<a href="${href}">x</a>`);
      expect(out).toBe('<a href="#">x</a>');
    }
    expect(sanitizeHtml('<div style="background:url(javascript:alert(1))">x</div>')).not.toContain('javascript');
  });

  it('replaces the whole quoted value rather than leaving a tail behind', () => {
    // The old fallback stopped at the first space inside the quotes and emitted
    // `href="#"` followed by the rest of the payload as stray markup.
    const out = sanitizeHtml('<a href="java\nscript:alert(1)">x</a>');
    expect(out).not.toContain('script:');
    expect(out).not.toContain('"\n');
    expect(sanitizeHtml('<img srcset="x 1x" onerror=1>')).toBe('<img srcset="x 1x">');
    expect(sanitizeHtml('<a href="https://example.com/a b">x</a>')).toBe('<a href="https://example.com/a b">x</a>');
  });

  it('uses the URL allowlist in validators', () => {
    expect(secureValidators.url('javascript:alert(1)').valid).toBe(false);
    expect(secureValidators.url('data:text/html,x').valid).toBe(false);
    expect(secureValidators.url('https://example.com').valid).toBe(true);
    expect(secureValidators.filename('../../etc/passwd').value).toBe('passwd');
  });

  it('omits the CORS origin header for disallowed origins', () => {
    const blocked = buildCorsHeaders({ origin: 'https://evil.example' }, { allowedOrigins: 'https://good.example' });
    expect(blocked['Access-Control-Allow-Origin']).toBeUndefined();
    const allowed = buildCorsHeaders({ origin: 'https://good.example' }, { allowedOrigins: 'https://good.example' });
    expect(allowed['Access-Control-Allow-Origin']).toBe('https://good.example');
  });

  it('blocks a zero-limit rate limiter', () => {
    const l = new RateLimiter({ maxRequests: 0, windowMs: 1000 });
    expect(l.check('x').allowed).toBe(false);
    l.destroy();
  });

  it('does not double-call throttle', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const t = throttle(fn, 100);
    t('a');
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(1);
    t('b');
    t('c');
    expect(fn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(fn).toHaveBeenLastCalledWith('c');
    vi.useRealTimers();
  });

  it('executes the first rafThrottle call', () => {
    vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
      return 1;
    });
    const fn = vi.fn();
    const t = rafThrottle(fn);
    t('a');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('a');
    vi.unstubAllGlobals();
  });

  it('rejects percent-encoded path traversal', () => {
    expect(validateFilePath('foo/%2e%2e/bar')).toBe(false);
    expect(validateFilePath('foo/%2fbar')).toBe(false);
    expect(validateFilePath('src/components/Button.tsx')).toBe(true);
  });

  it('does not put localhost in the default CSP', () => {
    expect(getCsp()).not.toContain('localhost');
  });

  it('rejects dot-only repo names', () => {
    expect(sanitizeRepoName('.')).toBeNull();
    expect(sanitizeRepoName('..')).toBeNull();
  });

  it('resets stateful validation regexes', () => {
    const re = /foo/g;
    expect(sanitizeInput('foo', { pattern: re }).valid).toBe(true);
    expect(sanitizeInput('foo', { pattern: re }).valid).toBe(true);
  });

  it('rejects invalid content lengths', () => {
    const waf = createWaf({ maxBodySize: 100 });
    expect(waf.checkBodySize({ 'content-length': '-1' })).toBe(false);
    expect(waf.checkBodySize({ 'content-length': 'abc' })).toBe(false);
    expect(waf.checkBodySize({ 'content-length': '50' })).toBe(true);
  });

  it('applies securityConfig custom patterns through the default firewall', () => {
    securityConfig.setConfig({
      customPatterns: [{ id: 'token', pattern: /secret-token/, category: 'suspicious', level: 'critical', description: 'secret token' }],
    });
    const r = firewall.process('secret-token');
    securityConfig.resetConfig();
    expect(r.safe).toBe(false);
    expect(r.threats.some(t => t.description === 'secret token')).toBe(true);
  });

  it('honors the sanitize action for non-critical threats', () => {
    securityConfig.setConfig({ threatAction: 'sanitize' });
    const r = firewall.process('alert(1)');
    securityConfig.resetConfig();
    expect(r.action).toBe('sanitized');
    expect(r.safe).toBe(true);
  });

  it('honors the log action through the default firewall', () => {
    securityConfig.setConfig({ threatAction: 'log' });
    const r = firewall.process('<script>alert(1)</script>');
    securityConfig.resetConfig();
    expect(r.action).toBe('log');
  });
});

describe('security hardening', () => {
  it('rejects URL credentials', () => {
    expect(sanitizeUrl('http://user:pass@example.com')).toBeNull();
  });

  it('preserves a space in a URL path', () => {
    expect(sanitizeUrl('https://example.com/a b')).toBe('https://example.com/a%20b');
  });

  it('escapes Windows reserved filenames', () => {
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('con.txt')).toBe('_con.txt');
  });

  it('strips CRLF from header input', () => {
    expect(sanitize('a\r\nb', 'header')).toBe('a b');
  });

  it('strips bidi controls', () => {
    expect(sanitizeText('a\u202Eb')).toBe('ab');
  });

  it('honors enabled false', () => {
    const result = createFirewall({ enabled: false }).process('<script>');
    expect(result.safe).toBe(true);
    expect(result.firewallEnabled).toBe(false);
  });

  it('resets sticky custom patterns', () => {
    const f = createFirewall({
      customPatterns: [{ id: 'x', pattern: /evil/y, category: 'suspicious', level: 'high', description: 'x' }],
    });
    expect(f.isSafe('evil')).toBe(false);
    expect(f.isSafe('evil')).toBe(false);
  });

  it('removes svg onload in the HTML fallback', () => {
    expect(sanitizeHtml('<svg/onload=alert(1)>')).not.toContain('onload');
  });

  it('decodes WAF query patterns', () => {
    expect(createWaf().checkQuery('x=%3Cscript%3E')).toMatchObject({ allowed: false });
  });

  it('WAF works when destructured', () => {
    const { checkRequest } = createWaf();
    expect(checkRequest({ headers: {}, url: '/?x=1' }).allowed).toBe(true);
  });

  it('adds Vary Origin to allowlisted CORS responses', () => {
    expect(buildCorsHeaders(
      { origin: 'https://a.example' },
      { allowedOrigins: 'https://a.example' },
    )).toMatchObject({ Vary: 'Origin', 'Access-Control-Allow-Origin': 'https://a.example' });
  });

  it('rejects a trailing branch slash', () => {
    expect(validateBranchName('feature/')).toBe(false);
  });

  it('rejects drive-letter paths', () => {
    expect(validateFilePath('C:/x')).toBe(false);
  });

  it('rejects .git repo names', () => {
    expect(validateRepoFullName('a/b.git')).toBe(false);
  });

  it('rejects trailing-dot repo names', () => {
    expect(sanitizeRepoName('foo.')).toBeNull();
  });

  it('locks object-src, base-uri, and form-action in the CSP', () => {
    const csp = getCsp();
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });
});


describe('regex-safety', () => {
  const refuse = (src: string, rule: string) => {
    try {
      validatePattern(src);
    } catch (e) {
      expect(e).toBeInstanceOf(UnsafePatternError);
      expect((e as UnsafePatternError).rule).toBe(rule);
      return;
    }
    throw new Error(`expected ${src} to be refused with ${rule}`);
  };

  it('refuses a repetition of a repetition', () => {
    refuse('(a+)+$', 'NESTED_QUANTIFIER');
    refuse('(a*)*', 'NESTED_QUANTIFIER');
    refuse('([a-z]+){2,}', 'NESTED_QUANTIFIER');
    refuse('((a+))+', 'NESTED_QUANTIFIER');
  });

  it('refuses an unbounded repeat of overlapping alternatives', () => {
    refuse('(a|aa)+', 'AMBIGUOUS_ALTERNATION');
    refuse('(a|a)+', 'AMBIGUOUS_ALTERNATION');
    refuse('(a|)+', 'AMBIGUOUS_ALTERNATION');
  });

  it('refuses backreferences', () => {
    refuse('(a)\\1', 'BACKREFERENCE');
    refuse('(?<x>a)\\k<x>', 'BACKREFERENCE');
  });

  it('refuses a repeat ceiling above the limit', () => {
    refuse('a{1,20000}', 'REPEAT_TOO_LARGE');
  });

  it('refuses a pattern over the length ceiling', () => {
    refuse('a'.repeat(MAX_PATTERN_LENGTH + 1), 'TOO_LONG');
  });

  it('refuses a non-string', () => {
    refuse(42 as unknown as string, 'NOT_A_STRING');
    refuse(null as unknown as string, 'NOT_A_STRING');
  });

  it('refuses an unbalanced pattern before the engine sees it', () => {
    refuse('(abc', 'UNBALANCED');
    refuse('[abc', 'UNBALANCED');
    refuse('abc\\', 'UNBALANCED');
    refuse('a)b(', 'UNBALANCED');
  });

  it('refuses what the engine cannot parse', () => {
    refuse('*', 'SYNTAX');
  });

  it('allows the shapes that cannot stack into a product', () => {
    for (const ok of ['(ab)+', '(\\d+)?', '(a{2})+', '(a|b)*', '(ab|ac)+', 'a{3}', '\\d{2,5}',
      '^(?:a|b)+$', '(?:ab)+', '(?<name>a)+', '(?=a)b', 'a[0-9]*', 'x(y)z']) {
      expect(isSafePattern(ok)).toBe(true);
    }
  });

  it('reports every rule, not only the first', () => {
    try {
      validatePattern('(a+)+\\1');
    } catch (e) {
      expect((e as UnsafePatternError).rules).toEqual(
        expect.arrayContaining(['NESTED_QUANTIFIER', 'BACKREFERENCE']),
      );
      expect((e as UnsafePatternError).code).toBe('INPUT_VALIDATION_FAILED');
      return;
    }
    throw new Error('expected refusal');
  });

  it('compiles a flagged pattern only through the explicit opt-in', () => {
    const seen: string[][] = [];
    const verdict = validatePattern('(a+)+$', { unsafe: true, onUnsafe: (r) => seen.push(r.rules) });
    expect(verdict.unsafe).toBe(true);
    expect(seen).toEqual([['NESTED_QUANTIFIER']]);
    expect(verdict.regex.test('aaa')).toBe(true);
  });

  it('keeps the length and syntax ceilings even with the opt-in', () => {
    expect(() => validatePattern('a'.repeat(MAX_PATTERN_LENGTH + 1), { unsafe: true }))
      .toThrow(UnsafePatternError);
    expect(() => validatePattern('*', { unsafe: true })).toThrow(UnsafePatternError);
  });

  it('compiles with flags and matches what it says', () => {
    expect(compilePattern('^a+$', 'i').test('AAA')).toBe(true);
    expect(compilePattern('^a+$').test('AAA')).toBe(false);
  });

  it('treats a glob as a literal string with a wildcard', () => {
    const re = globToRegExp('myorg/*');
    expect(re.test('myorg/repo')).toBe(true);
    expect(re.test('myorg/repo/nested')).toBe(true);
    expect(re.test('other/repo')).toBe(false);
    expect(re.test('myorg')).toBe(false);
  });

  it('escapes every metacharacter a glob carries', () => {
    expect(globToRegExp('a.b').test('a.b')).toBe(true);
    expect(globToRegExp('a.b').test('axb')).toBe(false);
    expect(globToRegExp('a(b').test('a(b')).toBe(true);
    expect(globToRegExp('a+b').test('a+b')).toBe(true);
    expect(globToRegExp('a+b').test('aab')).toBe(false);
    expect(globToRegExp('a.*').test('aXX')).toBe(false);
  });

  it('collapses a run of stars into one wildcard', () => {
    expect(globToRegExp('a' + '*'.repeat(100) + 'b').source).toBe('^a.*b$');
  });

  it('honours the glob ceilings', () => {
    expect(() => globToRegExp('a'.repeat(MAX_GLOB_LENGTH + 1))).toThrow(UnsafePatternError);
    expect(() => globToRegExp(7 as unknown as string)).toThrow(UnsafePatternError);
    expect(globToRegExp('A*', { caseInsensitive: true }).test('abc')).toBe(true);
  });

  it('validates the globs inside a filter expression, and passes a match-all through', () => {
    expect(validateFilterExpression('')).toBe('');
    expect(validateFilterExpression(null)).toBe(null);
    expect(validateFilterExpression('glob(path, "myorg/*")')).toBe('glob(path, "myorg/*")');
    expect(() => validateFilterExpression('glob(path, "' + 'a'.repeat(MAX_GLOB_LENGTH + 1) + '")'))
      .toThrow(UnsafePatternError);
    expect(() => validateFilterExpression(7)).toThrow(UnsafePatternError);
  });
});


describe('a WAF that read a parameter name as an event handler', () => {
  it('allows the parameters a form actually calls "on…"', () => {
    const { checkRequest } = createWaf();
    for (const url of ['/?online=1', '/?only=x', '/?once=true', '/?q=only=1']) {
      expect(checkRequest({ headers: {}, url })).toMatchObject({ allowed: true });
    }
  });

  it('still blocks a handler in a value, where one can be live', () => {
    const { checkRequest } = createWaf();
    expect(checkRequest({ headers: {}, url: '/?q=<img onerror=1>' }).allowed).toBe(false);
    expect(checkRequest({ headers: {}, url: '/?q=x onmouseover=1' }).allowed).toBe(false);
  });
});

describe('a URL the browser reads differently from the string', () => {
  it('rejects a backslash authority, which resolves to another host', () => {
    // new URL('/\\evil.com', 'https://good.example') is https://evil.com/
    for (const hostile of ['/\\evil.com', '\\/evil.com', '\\\\evil.com', '/\\/evil.com']) {
      expect(sanitizeUrl(hostile)).toBeNull();
    }
  });

  it('returns the normalised path, so what it emits is what the browser parses', () => {
    expect(sanitizeUrl('docs\\guide.md')).toBe('docs/guide.md');
    expect(sanitizeUrl('/docs/guide.md')).toBe('/docs/guide.md');
  });

  it('still allows an absolute URL whose path holds a backslash', () => {
    expect(sanitizeUrl('https://good.example/a\\b')).toBe('https://good.example/a/b');
  });

  // The parser is the problem here: it deletes a tab and percent-encodes the
  // rest, so `a\0b` left as `a%00b` - a truncation payload that arrives at the
  // server intact - and a relative path kept the NUL itself.
  it('refuses a control character instead of laundering it into %00', () => {
    expect(sanitizeUrl('https://good.example/a\u0000b')).toBeNull();
    expect(sanitizeUrl('https://good.example/a\u007fb')).toBeNull();
    expect(sanitizeUrl('https://good.example/a\tb')).toBeNull();
    expect(sanitizeUrl('docs/\u0000guide.md')).toBeNull();
    expect(sanitizeUrl('\u0000')).toBeNull();
  });

  it('still trims the whitespace around a value, and keeps a space inside one', () => {
    expect(sanitizeUrl('  https://good.example/x  ')).toBe('https://good.example/x');
    expect(sanitizeUrl('https://good.example/a b')).toBe('https://good.example/a%20b');
  });
});

describe('an entity that assembles a scheme', () => {
  it('removes a named-colon javascript: href, which the parser resolves', () => {
    const clean = sanitizeHtml('<a href="javascript&colon;alert(1)">x</a>');
    expect(clean).not.toContain('javascript');
    expect(clean).toContain('href="#"');
  });

  it('removes a scheme split by &Tab; or &NewLine;', () => {
    expect(sanitizeHtml('<a href="java&Tab;script&colon;alert(1)">x</a>')).not.toContain('script');
    expect(sanitizeHtml('<a href="java&NewLine;script&colon;alert(1)">x</a>')).not.toContain('script');
  });

  it('decodes once, so a double-encoded colon stays inert', () => {
    // &#38;colon; is the literal text "&colon;" to a parser, not a colon.
    const clean = sanitizeHtml('<a href="javascript&#38;colon;alert(1)">x</a>');
    expect(clean).toContain('href="javascript&#38;colon;alert(1)"');
  });

  it('removes a protocol-relative href built from &sol;', () => {
    expect(sanitizeHtml('<a href="&sol;&sol;evil.example">x</a>')).toContain('href="#"');
  });
});

describe('a filename cut at the length cap', () => {
  it('does not end in a dot, which Windows would drop', () => {
    const name = sanitizeFilename('a'.repeat(254) + '.');
    expect(name.endsWith('.')).toBe(false);
    expect(name.length).toBeLessThanOrEqual(255);
  });

  it('does not end in a hyphen either', () => {
    expect(sanitizeFilename('a'.repeat(254) + '-')).toBe('a'.repeat(254));
  });
});

describe('a CORS default nobody chose', () => {
  it('sends no origin at all when no allowlist is configured', () => {
    const headers = buildCorsHeaders({ origin: 'https://any.example' });
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(headers.Vary).toBeUndefined();
    expect(headers['Access-Control-Allow-Methods']).toBeTruthy();
  });

  it('sends a wildcard only when it is asked for', () => {
    expect(buildCorsHeaders({}, { allowedOrigins: '*' })['Access-Control-Allow-Origin']).toBe('*');
    expect(buildCorsHeaders({}, { allowedOrigins: 'https://a.example,*' })['Access-Control-Allow-Origin']).toBe('*');
  });

  it('treats an empty allowlist as no allowlist', () => {
    for (const empty of ['', '   ', [] as string[]]) {
      expect(buildCorsHeaders({ origin: 'https://a.example' }, { allowedOrigins: empty })['Access-Control-Allow-Origin'])
        .toBeUndefined();
    }
  });
});

describe('a CORS answer that depends on the origin', () => {
  it('sends Vary on the refusal, so a cache cannot hand the allowed answer over', () => {
    const headers = buildCorsHeaders({ origin: 'https://evil.example' }, { allowedOrigins: 'https://good.example' });
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(headers.Vary).toBe('Origin');
  });

  it('sends Vary on the allow as well', () => {
    const headers = buildCorsHeaders({ origin: 'https://good.example' }, { allowedOrigins: 'https://good.example' });
    expect(headers['Access-Control-Allow-Origin']).toBe('https://good.example');
    expect(headers.Vary).toBe('Origin');
  });

  it('takes an array of origins, which the option has always documented', () => {
    const headers = buildCorsHeaders({ origin: 'https://b.example' }, { allowedOrigins: ['https://a.example', 'https://b.example'] });
    expect(headers['Access-Control-Allow-Origin']).toBe('https://b.example');
  });
});

describe('edge runtime entry', () => {
  const here = dirname(fileURLToPath(import.meta.url));

  // weisync forked the compiled validators into a vendored copy because the
  // exports pointed at TypeScript source, which the Edge Runtime cannot load.
  // The fork drifted and lost two path patterns. Both halves of that regression
  // are caught here: an import creeping into validation.ts, and an exports map
  // that points back at src.
  it('validation.ts imports nothing, so the built file is self-contained', () => {
    const src = readFileSync(join(here, 'validation.ts'), 'utf8');
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/\brequire\s*\(/);
  });

  it('the exports map points at dist, never at src', () => {
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
    const entries = JSON.stringify(pkg.exports);
    expect(entries).not.toContain('./src/');
    expect(Object.keys(pkg.exports)).toEqual(expect.arrayContaining(['.', './validation']));
    for (const key of Object.keys(pkg.exports)) {
      const entry = pkg.exports[key];
      const paths = typeof entry === 'string' ? [entry] : Object.values(entry).flatMap(
        (v) => (typeof v === 'string' ? [v] : Object.values(v as Record<string, string>)),
      );
      expect(paths.every((p) => String(p).startsWith('./dist/'))).toBe(true);
    }
  });
});
