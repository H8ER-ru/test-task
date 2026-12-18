import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { BET_ROLLBACK, BET_SETTLED, BetEventType } from '../bets/bet-events';

export interface OutgoingEvent {
  routingKey: BetEventType;
  payload: Record<string, unknown>;
}

export interface SimulationOptions {
  /** Сколько ставок сгенерировать (событий будет больше: rollback'и и дубли). */
  count: number;
  /** Размер пула игроков: player-1 … player-N. */
  players: number;
  /** Доля выигрышных ставок. */
  winRate: number;
  /** Доля ставок, которые затем отменяются. */
  rollbackRate: number;
  /** Доля ставок, чей settled отправляется повторно (проверка идемпотентности). */
  duplicateRate: number;
  /** Доля rollback'ов, отправленных раньше своего settled (проверка порядка). */
  reorderRate: number;
  /** Курсы к USD: берём валюты и подбираем разумные суммы. */
  rates: ReadonlyMap<string, Decimal>;
  random?: () => number;
}

export const DEFAULT_SIMULATION: Omit<SimulationOptions, 'rates'> = {
  count: 100,
  players: 20,
  winRate: 0.45,
  rollbackRate: 0.1,
  duplicateRate: 0.05,
  reorderRate: 0.3,
};

/** Генератор тестовых событий: используется CLI-продюсером и dev-эндпоинтом. */
export function generateEvents(opts: SimulationOptions): OutgoingEvent[] {
  const rnd = opts.random ?? Math.random;
  const currencies = [...opts.rates.keys()];
  const events: OutgoingEvent[] = [];

  for (let i = 0; i < opts.count; i++) {
    const currency = currencies[Math.floor(rnd() * currencies.length)];
    const rate = opts.rates.get(currency)!;
    // Ставка эквивалентна 1–500 USD в своей валюте, с точностью под валюту (BTC — 8 знаков).
    const dp = rate.gte(100) ? 8 : 2;
    const stake = new Decimal(1 + rnd() * 499).div(rate).toDecimalPlaces(dp);
    const won = rnd() < opts.winRate;
    const winAmount = won ? stake.mul(1.1 + rnd() * 3.9).toDecimalPlaces(dp) : new Decimal(0);

    const settled = betSettled({
      playerId: `player-${1 + Math.floor(rnd() * opts.players)}`,
      currency,
      stake: stake.toFixed(),
      winAmount: winAmount.toFixed(),
    });

    if (rnd() < opts.rollbackRate) {
      const rollback = betRollback(String(settled.payload.betId));
      if (rnd() < opts.reorderRate) events.push(rollback, settled);
      else events.push(settled, rollback);
    } else {
      events.push(settled);
    }
    if (rnd() < opts.duplicateRate) events.push(settled);
  }
  return events;
}

export function betSettled(
  fields: Partial<{ betId: string; playerId: string; currency: string; stake: string; winAmount: string; settledAt: string }>,
): OutgoingEvent {
  return {
    routingKey: BET_SETTLED,
    payload: {
      betId: fields.betId ?? randomUUID(),
      playerId: fields.playerId ?? 'player-1',
      currency: fields.currency ?? 'USD',
      stake: fields.stake ?? '10',
      winAmount: fields.winAmount ?? '0',
      settledAt: fields.settledAt ?? new Date().toISOString(),
    },
  };
}

export function betRollback(betId: string): OutgoingEvent {
  return { routingKey: BET_ROLLBACK, payload: { betId, rolledBackAt: new Date().toISOString() } };
}
