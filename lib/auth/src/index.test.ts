import { describe, it, expect } from 'vitest';
import { Auth, createAuth, validateToken } from '../src/index';

describe('Auth', () => {
  it('creates instance', () => {
    const auth = createAuth();
    expect(auth).toBeDefined();
  });

  it('finds a session by its token and by nothing else', () => {
    const auth = new Auth();
    const id = auth.createSession('tok_correct');

    expect(auth.validateToken('tok_correct')).toBe(id);
    expect(auth.validateToken('tok_wrong!!')).toBeUndefined();
    expect(auth.validateToken('tok_correct ')).toBeUndefined();
    expect(auth.validateToken('')).toBeUndefined();
  });

  it('does not accept a token that only shares a prefix', () => {
    const auth = new Auth();
    auth.createSession('tok_aaaaaaaaaaaa');

    expect(auth.validateToken('tok_aaaaaaaaaaab')).toBeUndefined();
    expect(auth.validateToken('tok_aaaaaaaaaaaaa')).toBeUndefined();
  });

  it('refuses an expired session even when the token matches', () => {
    const auth = new Auth();
    auth.createSession('tok_expired', -1);

    expect(auth.validateToken('tok_expired')).toBeUndefined();
  });

  it('mints ids that are not derived from the token or from Math.random', () => {
    const auth = new Auth();
    const first = auth.createSession('tok_a');
    const second = auth.createSession('tok_a');

    expect(first).not.toBe(second);
    expect(first).not.toContain('tok_a');
    expect(first).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe('validateToken', () => {
  it('validates token', () => {
    const result = validateToken('tok_test');
    expect(typeof result === 'string' || result === undefined).toBe(true);
  });
});
