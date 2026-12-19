import { Nack } from '@golevelup/nestjs-rabbitmq';
import Decimal from 'decimal.js';
import { BET_ROLLBACK, BET_SETTLED } from '../src/bets/bet-events';
import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import type { ConsumeMessage } from 'amqplib';
import { BetsConsumer, RetryLater } from '../src/bets/bets.consumer';
import { BetsService } from '../src/bets/bets.service';
import { AppConfig, loadConfig } from '../src/config/config';
import { LeaderboardService } from '../src/leaderboard/leaderboard.service';
import { ScoreChanges } from '../src/leaderboard/score-changes';
import { BETS_RETRY_QUEUE, ORIGINAL_ROUTING_KEY_HEADER, RETRY_ATTEMPT_HEADER } from '../src/messaging/topology';
import { betRollback, betSettled, generateEvents } from '../src/producer/event-generator';
import { PgliteDb } from './pglite-db';

/** Интеграционные тесты: настоящий SQL на Postgres (PGlite), без брокера. */
describe('tournament (BetsConsumer + BetsService + LeaderboardService on Postgres)', () => {
  let db: PgliteDb;
  let config: AppConfig;
  let consumer: BetsConsumer;
  let leaderboard: LeaderboardService;

  const settle = (fields: Parameters<typeof betSettled>[0]) =>
    consumer.process(BET_SETTLED, betSettled(fields).payload);
  const rollback = (betId: string) => consumer.process(BET_ROLLBACK, betRollback(betId).payload);
  const pointsOf = async (playerId: string) => (await leaderboard.get(playerId)).me;

  function setup(overrides: Partial<AppConfig> = {}) {
    config = { ...loadConfig({}), leaderboardCacheTtlMs: 0, ...overrides };
    consumer = new BetsConsumer(new BetsService(db, config, new ScoreChanges()), config, {} as AmqpConnection);
    leaderboard = new LeaderboardService(db, config);
  }

  beforeAll(async () => {
    db = await PgliteDb.create();
  });
  beforeEach(async () => {
    await db.query('TRUNCATE bets, player_scores');
    setup();
  });
  afterAll(() => db.close());

  it('ignores duplicate bet.settled (idempotent by betId)', async () => {
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '50' });
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '50' });
    await settle({ betId: 'b1', playerId: 'bob', winAmount: '500' });

    const lb = await leaderboard.get();
    expect(lb.top).toEqual([{ rank: 1, playerId: 'alice', points: 50 }]);
  });

  it('bet.rollback removes exactly the points of that bet, at the stored rate', async () => {
    await settle({ betId: 'b1', playerId: 'alice', currency: 'EUR', winAmount: '100' }); // 108
    await settle({ betId: 'b2', playerId: 'alice', winAmount: '30' });
    // курс в конфиге поменялся: откат всё равно вычитает 108, а не 200
    setup({ currencyRates: new Map([['USD', new Decimal(1)], ['EUR', new Decimal(2)]]) });
    await rollback('b1');

    expect(await pointsOf('alice')).toMatchObject({ points: 30, rank: 1 });
  });

  it('repeated rollback is a no-op', async () => {
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '50' });
    await settle({ betId: 'b2', playerId: 'alice', winAmount: '30' });
    await rollback('b1');
    await rollback('b1');

    expect(await pointsOf('alice')).toMatchObject({ points: 30 });
  });

  it('rollback before settled: the late settled is ignored', async () => {
    await rollback('b1');
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '50' });
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '50' });

    expect(await pointsOf('alice')).toEqual({ playerId: 'alice', points: 0, rank: null });
    const [bet] = await db.query(`SELECT status, player_id, win_amount FROM bets WHERE bet_id = 'b1'`);
    expect(bet).toMatchObject({ status: 'rolled_back', player_id: 'alice' }); // data kept for audit
  });

  it('a player with 0 points or no bets is not ranked: me = { points: 0, rank: null }', async () => {
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '0' });

    const lb = await leaderboard.get('alice');
    expect(lb.top).toEqual([]);
    expect(lb.me).toEqual({ playerId: 'alice', points: 0, rank: null });
    expect((await leaderboard.get('ghost')).me).toEqual({ playerId: 'ghost', points: 0, rank: null });
  });

  it('orders by points desc, ties broken by who reached the score first', async () => {
    await settle({ betId: 'b1', playerId: 'bob', winAmount: '10' });
    await settle({ betId: 'b2', playerId: 'carol', winAmount: '30' });
    await settle({ betId: 'b3', playerId: 'alice', winAmount: '10' });
    await settle({ betId: 'b4', playerId: 'bob', winAmount: '0' });

    const lb = await leaderboard.get('alice');
    expect(lb.top.map((e) => [e.rank, e.playerId, e.points])).toEqual([
      [1, 'carol', 30],
      [2, 'bob', 10],
      [3, 'alice', 10],
    ]);
    expect(lb.me).toEqual({ playerId: 'alice', points: 10, rank: 3 });
  });

  it('returns top 100 and the exact position of a player outside it', async () => {
    for (let i = 1; i <= 105; i++) {
      await settle({ betId: `b${i}`, playerId: `p${i}`, winAmount: String(1000 - i) });
    }
    const lb = await leaderboard.get('p103');
    expect(lb.top).toHaveLength(100);
    expect(lb.top[0]).toEqual({ rank: 1, playerId: 'p1', points: 999 });
    expect(lb.top[99]).toEqual({ rank: 100, playerId: 'p100', points: 900 });
    expect(lb.me).toEqual({ playerId: 'p103', points: 897, rank: 103 });
  });

  it('bets settled outside the tournament window give no points', async () => {
    setup({ tournament: { startsAt: new Date('2026-12-01T00:00:00Z'), endsAt: new Date('2027-01-01T00:00:00Z') } });
    await settle({ betId: 'b1', playerId: 'alice', winAmount: '10', settledAt: '2026-11-30T23:59:59Z' });
    await settle({ betId: 'b2', playerId: 'alice', winAmount: '20', settledAt: '2026-12-15T12:00:00Z' });
    await settle({ betId: 'b3', playerId: 'alice', winAmount: '40', settledAt: '2027-01-01T00:00:00Z' });

    expect(await pointsOf('alice')).toMatchObject({ points: 20 });
  });

  describe('top cache', () => {
    it('serves top from cache within TTL; position of a player outside it stays fresh', async () => {
      setup({ leaderboardCacheTtlMs: 60_000 });
      await settle({ betId: 'b1', playerId: 'alice', winAmount: '100' });
      expect((await leaderboard.get()).top).toEqual([{ rank: 1, playerId: 'alice', points: 100 }]);

      await settle({ betId: 'b2', playerId: 'bob', winAmount: '500' });
      const lb = await leaderboard.get('bob');
      expect(lb.top).toEqual([{ rank: 1, playerId: 'alice', points: 100 }]);
      expect(lb.me).toEqual({ playerId: 'bob', points: 500, rank: 1 });
    });

    it('hits the DB once per TTL for the top, and once per request for an outside player', async () => {
      setup({ leaderboardCacheTtlMs: 60_000 });
      await settle({ betId: 'b1', playerId: 'alice', winAmount: '100' });
      const spy = jest.spyOn(db, 'query');
      try {
        await Promise.all(Array.from({ length: 10 }, () => leaderboard.get()));
        expect(spy).toHaveBeenCalledTimes(1);
        await leaderboard.get('alice');
        await leaderboard.get('ghost');
        expect(spy).toHaveBeenCalledTimes(2);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('acknowledgement', () => {
    it('invalid payloads and unknown currency go to DLQ (nack without requeue)', async () => {
      for (const result of [
        await consumer.process(BET_SETTLED, 'not json'),
        await consumer.process(BET_SETTLED, { betId: 'x' }),
        await consumer.process(BET_ROLLBACK, {}),
        await consumer.process('bet.unknown', { betId: 'x' }),
        await settle({ betId: 'b1', playerId: 'alice', currency: 'XYZ', winAmount: '10' }),
      ]) {
        expect(result).toBeInstanceOf(Nack);
        expect((result as Nack).requeue).toBe(false);
      }
      expect(await db.query('SELECT * FROM bets')).toEqual([]);
    });

    describe('transient errors', () => {
      const published: Array<{ exchange: string; routingKey: string; content: unknown; options: any }> = [];
      let publishFails = false;
      const amqp = {
        publish: async (exchange: string, routingKey: string, content: unknown, options: unknown) => {
          if (publishFails) throw new Error('channel closed');
          published.push({ exchange, routingKey, content, options });
          return true;
        },
      } as unknown as AmqpConnection;
      const failingService = { settle: () => Promise.reject(new Error('connection terminated')) } as unknown as BetsService;
      const failing = () => new BetsConsumer(failingService, { ...config, rabbitmqMaxRetries: 3, rabbitmqRetryDelayMs: 2000 }, amqp);
      const payload = betSettled({}).payload;
      const message = (headers?: Record<string, unknown>) =>
        ({
          content: Buffer.from(JSON.stringify(payload)),
          fields: { routingKey: headers ? BETS_RETRY_QUEUE : BET_SETTLED, redelivered: false },
          properties: { contentType: 'application/json', headers },
        }) as unknown as ConsumeMessage;

      beforeEach(() => {
        published.length = 0;
        publishFails = false;
      });

      it('are retried with a delay up to rabbitmqMaxRetries, then sent to DLQ', async () => {
        expect(await failing().process(BET_SETTLED, payload, 0)).toEqual(new RetryLater(1));
        expect(await failing().process(BET_SETTLED, payload, 2)).toEqual(new RetryLater(3));
        expect(await failing().process(BET_SETTLED, payload, 3)).toMatchObject({ requeue: false });
      });

      it('handle() publishes a delayed copy to the retry queue and acks the original', async () => {
        const msg = message();
        expect(await failing().handle(payload, msg)).toBeUndefined();
        expect(published).toEqual([
          {
            exchange: '',
            routingKey: BETS_RETRY_QUEUE,
            content: msg.content,
            options: expect.objectContaining({
              persistent: true,
              expiration: '2000',
              headers: { [RETRY_ATTEMPT_HEADER]: 1, [ORIGINAL_ROUTING_KEY_HEADER]: BET_SETTLED },
            }),
          },
        ]);
      });

      it('handle() takes routing key and attempt from headers of a retried message', async () => {
        const retried = message({
          [RETRY_ATTEMPT_HEADER]: 1,
          [ORIGINAL_ROUTING_KEY_HEADER]: BET_SETTLED,
          'x-death': [{ count: 1 }],
        });
        await failing().handle(payload, retried);
        expect(published[0].options.headers).toEqual({ [RETRY_ATTEMPT_HEADER]: 2, [ORIGINAL_ROUTING_KEY_HEADER]: BET_SETTLED });

        const last = message({ [RETRY_ATTEMPT_HEADER]: 3, [ORIGINAL_ROUTING_KEY_HEADER]: BET_SETTLED });
        expect(await failing().handle(payload, last)).toMatchObject({ requeue: false });
        expect(published).toHaveLength(1);
      });

      it('handle() requeues the message if the retry copy cannot be published', async () => {
        publishFails = true;
        expect(await failing().handle(payload, message())).toMatchObject({ requeue: true });
      });
    });

    it('points overflow goes straight to DLQ', async () => {
      const result = await settle({ betId: 'huge', playerId: 'alice', winAmount: '100000000000000000' });
      expect(result).toBeInstanceOf(Nack);
      expect((result as Nack).requeue).toBe(false);
      expect(await db.query('SELECT * FROM bets')).toEqual([]);
    });
  });

  it('simulation: leaderboard matches an independent in-memory model', async () => {
    let seed = 42;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const events = generateEvents({
      count: 300,
      players: 15,
      winRate: 0.5,
      rollbackRate: 0.2,
      duplicateRate: 0.1,
      reorderRate: 0.5,
      rates: config.currencyRates,
      random,
    });

    const rolledBack = new Set<string>();
    const bets = new Map<string, { playerId: string; points: number }>();
    for (const e of events) {
      const p = e.payload as Record<string, string>;
      if (e.routingKey === BET_ROLLBACK) rolledBack.add(p.betId);
      else if (!bets.has(p.betId)) {
        const usd = new Decimal(p.winAmount).mul(config.currencyRates.get(p.currency)!);
        bets.set(p.betId, { playerId: p.playerId, points: usd.floor().toNumber() });
      }
    }
    const expected = new Map<string, number>();
    for (const [betId, b] of bets) {
      if (rolledBack.has(betId)) continue;
      expected.set(b.playerId, (expected.get(b.playerId) ?? 0) + b.points);
    }

    for (const e of events) {
      expect(await consumer.process(e.routingKey, e.payload)).toBeUndefined();
    }

    const lb = await leaderboard.get();
    const actual = new Map(lb.top.map((e) => [e.playerId, e.points]));
    const expectedRanked = new Map([...expected].filter(([, pts]) => pts > 0));
    expect(actual).toEqual(expectedRanked);
    expect(lb.top.map((e) => e.points)).toEqual([...lb.top.map((e) => e.points)].sort((a, b) => b - a));
    expect(rolledBack.size).toBeGreaterThan(0);
  });
});
