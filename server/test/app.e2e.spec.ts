import { randomUUID } from 'node:crypto';
import amqp from 'amqplib';
import { BETS_EXCHANGE } from '../src/messaging/topology';

/**
 * E2E на поднятом стеке: RabbitMQ → consumer → Postgres → HTTP.
 *   docker compose up -d --build && cd server && npm run test:e2e
 * ID игроков уникальны на прогон, поэтому тест можно гонять повторно на той же БД.
 */
const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3000/api';
const RABBITMQ_URL = process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672';

type Me = { playerId: string; points: number; rank: number | null };

async function getMe(playerId: string): Promise<Me> {
  const res = await fetch(`${API_URL}/leaderboard`, { headers: { 'X-Player-Id': playerId } });
  if (!res.ok) throw new Error(`leaderboard: HTTP ${res.status}`);
  return ((await res.json()) as { me: Me }).me;
}

async function eventually<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T;
  do {
    last = await fn();
    if (check(last)) return last;
    await new Promise((r) => setTimeout(r, 250));
  } while (Date.now() < deadline);
  return last;
}

describe('e2e: events through RabbitMQ change the leaderboard', () => {
  let connection: amqp.ChannelModel;
  let channel: amqp.ConfirmChannel;
  const run = randomUUID().slice(0, 8);
  const alice = `e2e-${run}-alice`;
  const bob = `e2e-${run}-bob`;

  const publish = async (routingKey: string, payload: unknown) => {
    channel.publish(BETS_EXCHANGE, routingKey, Buffer.from(JSON.stringify(payload)), { persistent: true });
    await channel.waitForConfirms();
  };
  const settled = (betId: string, playerId: string, currency: string, winAmount: string) =>
    publish('bet.settled', { betId, playerId, currency, stake: '1', winAmount, settledAt: new Date().toISOString() });

  beforeAll(async () => {
    connection = await amqp.connect(RABBITMQ_URL);
    channel = await connection.createConfirmChannel();
    await channel.assertExchange(BETS_EXCHANGE, 'topic', { durable: true });
  });
  afterAll(async () => {
    await connection?.close();
  });

  it('settled → points, duplicate ignored, rollback (even before settled) respected', async () => {
    await settled(`${run}-1`, alice, 'USD', '150.75');
    await settled(`${run}-1`, alice, 'USD', '150.75'); // duplicate
    await settled(`${run}-2`, alice, 'EUR', '100');
    await settled(`${run}-3`, bob, 'USD', '10');
    await publish('bet.rollback', { betId: `${run}-4` });
    await settled(`${run}-4`, bob, 'USD', '1000');

    expect(await eventually(() => getMe(alice), (m) => m.points === 258)).toMatchObject({ points: 258 });
    expect(await eventually(() => getMe(bob), (m) => m.points === 10)).toMatchObject({ points: 10 });

    await publish('bet.rollback', { betId: `${run}-2` });
    const me = await eventually(() => getMe(alice), (m) => m.points === 150);
    expect(me.points).toBe(150);
    expect(me.rank).not.toBeNull();
  });

  it('invalid messages do not block the queue', async () => {
    channel.publish(BETS_EXCHANGE, 'bet.settled', Buffer.from('not json'));
    await publish('bet.settled', { betId: `${run}-bad` });
    await settled(`${run}-5`, `e2e-${run}-carol`, 'USD', '7');

    const carol = await eventually(() => getMe(`e2e-${run}-carol`), (m) => m.points === 7);
    expect(carol.points).toBe(7);
  });
});
