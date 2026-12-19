import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import { BET_SETTLED } from '../src/bets/bet-events';
import { BetsConsumer } from '../src/bets/bets.consumer';
import { BetsModule } from '../src/bets/bets.module';
import { loadConfig } from '../src/config/config';
import { ConfigModule } from '../src/config/config.module';
import { Db } from '../src/database/db';
import { LEADERBOARD_WS_NAMESPACE, LEADERBOARD_WS_PATH, SubscribeAck } from '../src/leaderboard/leaderboard.gateway';
import { Leaderboard } from '../src/leaderboard/leaderboard.service';
import { LeaderboardModule } from '../src/leaderboard/leaderboard.module';
import { betSettled } from '../src/producer/event-generator';
import { PgliteDb } from './pglite-db';

/** Лидерборд по WebSocket: настоящий socket.io-сервер Nest и клиент, БД на PGlite. */
describe('Leaderboard WebSocket', () => {
  let app: INestApplication;
  let db: PgliteDb;
  let url: string;
  const sockets: Socket[] = [];

  const connect = async () => {
    const socket = io(`${url}${LEADERBOARD_WS_NAMESPACE}`, { path: LEADERBOARD_WS_PATH, transports: ['websocket'] });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => socket.once('connect', resolve).once('connect_error', reject));
    return socket;
  };
  const subscribe = (socket: Socket, playerId?: string) =>
    socket.timeout(2000).emitWithAck('subscribe', { playerId }) as Promise<SubscribeAck>;
  const nextPush = (socket: Socket) =>
    new Promise<Leaderboard>((resolve) => socket.once('leaderboard', resolve));
  const settle = (betId: string, playerId: string, winAmount: string) =>
    app.get(BetsConsumer).process(BET_SETTLED, betSettled({ betId, playerId, winAmount }).payload);

  beforeAll(async () => {
    db = await PgliteDb.create();

    @Global()
    @Module({
      providers: [
        { provide: Db, useValue: db },
        { provide: AmqpConnection, useValue: {} },
      ],
      exports: [Db, AmqpConnection],
    })
    class TestDbModule {}

    // Кэш топа включён (1 с): проверяем, что push не отдаёт устаревший топ.
    const config = { ...loadConfig({}), leaderboardCacheTtlMs: 1000, leaderboardPushIntervalMs: 50 };
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(config), TestDbModule, BetsModule, LeaderboardModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    await settle('b1', 'alice', '300');
    await settle('b2', 'bob', '200');
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
    await db.close();
  });

  it('subscribe returns the current snapshot; invalid playerId is rejected', async () => {
    const socket = await connect();

    const ack = await subscribe(socket, 'bob');
    expect(ack).toEqual({
      ok: true,
      leaderboard: {
        top: [
          { rank: 1, playerId: 'alice', points: 300 },
          { rank: 2, playerId: 'bob', points: 200 },
        ],
        me: { rank: 2, playerId: 'bob', points: 200 },
      },
    });

    expect(await subscribe(socket, 'x'.repeat(129))).toMatchObject({ ok: false });
  });

  it('pushes a fresh leaderboard to every subscriber after points change', async () => {
    const carol = await connect();
    const anon = await connect();
    await subscribe(carol, 'carol');
    await subscribe(anon);

    const carolPush = nextPush(carol);
    const anonPush = nextPush(anon);
    await settle('b3', 'carol', '1000');

    const expectedTop = [
      { rank: 1, playerId: 'carol', points: 1000 },
      { rank: 2, playerId: 'alice', points: 300 },
      { rank: 3, playerId: 'bob', points: 200 },
    ];
    expect(await carolPush).toEqual({ top: expectedTop, me: { rank: 1, playerId: 'carol', points: 1000 } });
    expect(await anonPush).toEqual({ top: expectedTop, me: null });
  });
});
