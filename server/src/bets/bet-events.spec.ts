import { parseBetRollback, parseBetSettled } from './bet-events';

const valid = {
  betId: 'bet-1',
  playerId: 'player-1',
  currency: 'EUR',
  stake: 10,
  winAmount: '25.50',
  settledAt: '2026-12-17T10:00:00Z',
};

describe('bet.settled schema', () => {
  it('parses a valid event and normalizes types', () => {
    const r = parseBetSettled({ ...valid, betId: 42, currency: ' eur ' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.event.betId).toBe('42');
    expect(r.event.currency).toBe('EUR');
    expect(r.event.stake.toString()).toBe('10');
    expect(r.event.winAmount.toString()).toBe('25.5');
    expect(r.event.settledAt.toISOString()).toBe('2026-12-17T10:00:00.000Z');
  });

  it.each([
    ['missing playerId', { ...valid, playerId: undefined }],
    ['negative winAmount', { ...valid, winAmount: -1 }],
    ['too many decimals', { ...valid, winAmount: '1.123456789' }],
    ['bad date', { ...valid, settledAt: 'yesterday' }],
    ['not an object', 'not json at all'],
  ])('rejects %s', (_name, payload) => {
    expect(parseBetSettled(payload).ok).toBe(false);
  });
});

describe('bet.rollback schema', () => {
  it('requires only betId and ignores extra fields', () => {
    expect(parseBetRollback({ betId: 'bet-1', playerId: 'p', anything: true })).toMatchObject({
      ok: true,
      event: { betId: 'bet-1' },
    });
    expect(parseBetRollback({ playerId: 'p' }).ok).toBe(false);
  });
});
