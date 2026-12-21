/**
 * Money is an integer count of minor units and a currency code. Never a float.
 *
 * `0.1 + 0.2` is the reason. A payment library that accepts a decimal amount
 * accepts rounding drift, and rounding drift in a ledger is a reconciliation
 * ticket six weeks later. The smallest unit is the unit: 1000 is ten dollars
 * and ten yuan and a thousand yen, and the currency says which.
 */

export interface Money {
  /** Integer minor units. 1099 with currency 'USD' is $10.99. */
  readonly amount: number;
  /** ISO-4217, upper case. */
  readonly currency: string;
}

export class MoneyError extends Error {
  readonly code = 'MONEY_INVALID';
  constructor(message: string) {
    super(`money: ${message}`);
    this.name = 'MoneyError';
  }
}

export function money(amount: number, currency: string): Money {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
    throw new MoneyError(`amount must be a safe integer of minor units, got ${String(amount)}`);
  }
  if (amount < 0) throw new MoneyError(`amount must be >= 0, got ${amount}`);
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new MoneyError(`currency must be an ISO-4217 code in upper case, got ${String(currency)}`);
  }
  return Object.freeze({ amount, currency });
}

function assertSame(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new MoneyError(`cannot combine ${a.currency} with ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSame(a, b);
  return money(a.amount + b.amount, a.currency);
}

/** Throws rather than returning a negative: a refund larger than its charge is a bug. */
export function subtract(a: Money, b: Money): Money {
  assertSame(a, b);
  const result = a.amount - b.amount;
  if (result < 0) throw new MoneyError(`subtracting ${b.amount} from ${a.amount} ${a.currency} would be negative`);
  return money(result, a.currency);
}

export function isZero(value: Money): boolean {
  return value.amount === 0;
}

export function equals(a: Money, b: Money): boolean {
  return a.amount === b.amount && a.currency === b.currency;
}

/** Sum of a non-empty list; throws on an empty list because it has no currency. */
export function sum(values: readonly Money[]): Money {
  if (values.length === 0) throw new MoneyError('cannot sum an empty list: the currency is unknown');
  return values.reduce((total, value) => add(total, value));
}
