import { describe, expect, it } from 'vitest';
import { FORWARDED_IP_HEADERS, getClientIP, getCsp, getSecurityHeaders } from './index';

describe('getClientIP trusts one header by default', () => {
  it('ignores a forged X-Forwarded-For', () => {
    expect(getClientIP({ 'X-Forwarded-For': '203.0.113.7' })).toBeNull();
    expect(getClientIP({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })).toBeNull();
    expect(getClientIP(new Headers({ 'X-Forwarded-For': '203.0.113.7' }))).toBeNull();
  });

  it('ignores forged X-Real-IP and True-Client-IP too', () => {
    expect(getClientIP({ 'X-Real-IP': '203.0.113.7' })).toBeNull();
    expect(getClientIP({ 'True-Client-IP': '203.0.113.7' })).toBeNull();
  });

  it('reads CF-Connecting-IP, which the edge overwrites', () => {
    expect(getClientIP({ 'CF-Connecting-IP': '198.51.100.4' })).toBe('198.51.100.4');
    expect(getClientIP(new Headers({ 'cf-connecting-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });

  it('lets a caller opt into the forwarded headers it actually trusts', () => {
    const headers = { 'X-Forwarded-For': '203.0.113.7, 10.0.0.1', 'X-Real-IP': '203.0.113.8' };

    expect(getClientIP(headers, { headers: ['X-Real-IP', ...FORWARDED_IP_HEADERS] })).toBe('203.0.113.8');
    expect(getClientIP(headers, { headers: ['X-Forwarded-For'] })).toBe('203.0.113.7');
  });

  it('refuses a header value that is not an address', () => {
    expect(getClientIP({ 'CF-Connecting-IP': '<script>alert(1)</script>' })).toBeNull();
    expect(getClientIP({ 'CF-Connecting-IP': 'not an ip' })).toBeNull();
    expect(getClientIP({ 'CF-Connecting-IP': '' })).toBeNull();
  });
});

describe('the default CSP asks for nothing it does not need', () => {
  it('has no unsafe-inline and no non-self host', () => {
    const csp = getCsp();

    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('fonts.googleapis.com');
    expect(csp).not.toContain('api.github.com');
  });

  it('still lets a caller add what the app needs', () => {
    const csp = getCsp({ styleSrc: ["'unsafe-inline'"], connectSrc: ['https://api.github.com'] });

    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("connect-src 'self' https://api.github.com");
  });
});

describe('getSecurityHeaders', () => {
  it('omits X-XSS-Protection and keeps the headers that still matter', () => {
    const headers = getSecurityHeaders();

    expect(headers).not.toHaveProperty('X-XSS-Protection');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });
});
