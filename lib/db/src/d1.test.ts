import { describe, expectTypeOf, it } from 'vitest';
import type { D1Database, D1PreparedStatement, D1Result } from '../src/d1';

/**
 * This module is types only, so the assertions are type-level: a shape that a
 * real binding satisfies must be accepted, and one that a caller guessed wrong
 * must not be.
 */
describe('the D1 port', () => {
  it('accepts a binding that only prepares statements', () => {
    const narrow: D1Database = {
      prepare: () => ({}) as D1PreparedStatement,
    };

    expectTypeOf(narrow).toMatchTypeOf<D1Database>();
  });

  it('accepts a real binding, which has more than the port asks for', () => {
    const wide = {
      prepare: () => ({}) as D1PreparedStatement,
      batch: async () => [] as D1Result[],
      exec: async () => ({ count: 0, duration: 0 }),
      dump: async () => new ArrayBuffer(0),
    };

    expectTypeOf(wide).toMatchTypeOf<D1Database>();
  });

  it('reads a statement result either way: rows, or a change count', () => {
    const rows: D1Result<{ id: number }> = { results: [{ id: 1 }], success: true };
    const write: D1Result = { results: [], meta: { changes: 1 } };

    expectTypeOf(rows.results).toEqualTypeOf<{ id: number }[] | undefined>();
    expectTypeOf(write.meta?.changes).toEqualTypeOf<number | undefined>();
  });

  it('does not accept a binding that is missing prepare', () => {
    // @ts-expect-error a D1 binding prepares statements; anything else is a guess
    const notADatabase: D1Database = { query: async () => ({}) };
    expectTypeOf(notADatabase).not.toBeNever();
  });
});
