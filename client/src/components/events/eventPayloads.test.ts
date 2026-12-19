import { describe, expect, it } from 'vitest';
import { normalizeSettleForm, previewPoints, validateSettleForm } from './eventPayloads';

const valid = { betId: 'b1', playerId: 'alice', currency: 'USD', stake: '10', winAmount: '25' };

describe('previewPoints', () => {
  it.each([
    ['25', '1', 25],
    ['10.99', '1.08', 11],
    ['23000', '0.011', 253], // float: 252.99999999999997
    ['0.35', '43000', 15050], // float: 15049.999999999998
    ['0,57', '43000', 24510],
    ['0', '43000', 0],
  ])('%s × %s → %i', (win, rate, expected) => {
    expect(previewPoints(win, rate)).toBe(expected);
  });

  it('returns null for an invalid amount or an unknown rate', () => {
    expect(previewPoints('-5', '1')).toBeNull();
    expect(previewPoints('abc', '1')).toBeNull();
    expect(previewPoints('10', undefined)).toBeNull();
  });
});

describe('validateSettleForm / normalizeSettleForm', () => {
  it('accepts a valid form', () => {
    expect(validateSettleForm(valid)).toEqual({});
    expect(validateSettleForm({ ...valid, stake: ' 10,5 ', winAmount: '0.00000001' })).toEqual({});
  });

  it('reports every invalid field', () => {
    expect(
      validateSettleForm({ ...valid, betId: ' ', playerId: 'x'.repeat(129), stake: '-1', winAmount: '1e5' }),
    ).toEqual({
      betId: expect.any(String),
      playerId: expect.any(String),
      stake: expect.any(String),
      winAmount: expect.any(String),
    });
    expect(validateSettleForm({ ...valid, winAmount: '1' + '0'.repeat(18) })).toHaveProperty('winAmount');
  });

  it('trims ids and normalizes amounts', () => {
    expect(normalizeSettleForm({ ...valid, betId: ' b1 ', playerId: ' alice ', stake: ' 10,5' })).toEqual({
      ...valid,
      stake: '10.5',
    });
  });
});
