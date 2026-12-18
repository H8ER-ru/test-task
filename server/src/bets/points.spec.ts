import Decimal from 'decimal.js';
import { calculatePoints, UnknownCurrencyError } from './points';

const rates = new Map<string, Decimal>([
  ['USD', new Decimal(1)],
  ['EUR', new Decimal('1.08')],
  ['RUB', new Decimal('0.011')],
]);

describe('calculatePoints', () => {
  it.each([
    ['99.99', 'USD', 99],
    ['10.99', 'EUR', 11],
    ['23000', 'RUB', 253], // float 23000 × 0.011 = 252.99999999999997, floor дал бы 252
  ])('%s %s -> %i points', (win, currency, expected) => {
    expect(calculatePoints(new Decimal(win), currency, rates).points).toBe(expected);
  });

  it('throws on unknown currency', () => {
    expect(() => calculatePoints(new Decimal(1), 'XYZ', rates)).toThrow(UnknownCurrencyError);
  });
});
