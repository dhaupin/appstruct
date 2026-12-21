import { describe, expect, it } from 'vitest';
import { add, equals, isZero, money, subtract, sum, MoneyError } from './index';

describe('money', () => {
  it('holds integer minor units', () => {
    expect(money(1099, 'USD')).toEqual({ amount: 1099, currency: 'USD' });
    expect(money(0, 'JPY')).toEqual({ amount: 0, currency: 'JPY' });
  });

  it('refuses a float, a negative, or a bad currency', () => {
    expect(() => money(10.99, 'USD')).toThrow(MoneyError);
    expect(() => money(-1, 'USD')).toThrow(/>= 0/);
    expect(() => money(100, 'usd')).toThrow(/ISO-4217/);
    expect(() => money(100, 'US')).toThrow(/ISO-4217/);
    expect(() => money(Number.MAX_SAFE_INTEGER + 2, 'USD')).toThrow(/safe integer/);
  });

  it('adds and subtracts within one currency', () => {
    expect(add(money(100, 'EUR'), money(250, 'EUR'))).toEqual({ amount: 350, currency: 'EUR' });
    expect(subtract(money(1000, 'EUR'), money(250, 'EUR'))).toEqual({ amount: 750, currency: 'EUR' });
  });

  it('refuses to combine currencies', () => {
    expect(() => add(money(100, 'EUR'), money(100, 'USD'))).toThrow(/cannot combine/);
    expect(() => subtract(money(100, 'EUR'), money(100, 'USD'))).toThrow(/cannot combine/);
  });

  it('refuses to go negative rather than returning a negative', () => {
    expect(() => subtract(money(100, 'EUR'), money(101, 'EUR'))).toThrow(/would be negative/);
  });

  it('compares and sums', () => {
    expect(isZero(money(0, 'USD'))).toBe(true);
    expect(equals(money(5, 'USD'), money(5, 'USD'))).toBe(true);
    expect(equals(money(5, 'USD'), money(5, 'EUR'))).toBe(false);
    expect(sum([money(100, 'USD'), money(200, 'USD')])).toEqual({ amount: 300, currency: 'USD' });
    expect(() => sum([])).toThrow(/empty list/);
  });
});
