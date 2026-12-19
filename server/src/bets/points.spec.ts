import Decimal from 'decimal.js';
import { calculatePoints, PointsOverflowError, UnknownCurrencyError, UnprocessableEventError } from './points';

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
    // Больше 20 значащих цифр: Decimal с precision по умолчанию округлил бы вверх и дал +1 очко.
    ['9999999999999.99999999', 'USD', 9999999999999],
    ['999999999999.99999999', 'EUR', 1079999999999],
  ])('%s %s -> %i points', (win, currency, expected) => {
    expect(calculatePoints(new Decimal(win), currency, rates).points).toBe(expected);
  });

  it('throws on unknown currency', () => {
    expect(() => calculatePoints(new Decimal(1), 'XYZ', rates)).toThrow(UnknownCurrencyError);
  });

  it('keeps the exact USD amount for audit', () => {
    expect(calculatePoints(new Decimal('999999999999.99999999'), 'EUR', rates).winAmountUsd.toFixed()).toBe(
      '1079999999999.9999999892',
    );
  });

  it('rejects points beyond MAX_SAFE_INTEGER as unprocessable', () => {
    const calc = () => calculatePoints(new Decimal('1e17'), 'USD', rates);
    expect(calc).toThrow(PointsOverflowError);
    expect(calc).toThrow(UnprocessableEventError);
  });
});
