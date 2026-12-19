import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BET_SETTLED } from '../src/bets/bet-events';
import { BetsConsumer } from '../src/bets/bets.consumer';
import { BetsModule } from '../src/bets/bets.module';
import { loadConfig } from '../src/config/config';
import { ConfigModule } from '../src/config/config.module';
import { Db } from '../src/database/db';
import { LeaderboardModule } from '../src/leaderboard/leaderboard.module';
import { DevProducerController } from '../src/producer/dev-producer.controller';
import { betSettled } from '../src/producer/event-generator';
import { TournamentController } from '../src/tournament/tournament.controller';
import { PgliteDb } from './pglite-db';

describe('HTTP API', () => {
  let app: INestApplication;
  let db: PgliteDb;
  const published: Array<{ exchange: string; routingKey: string; payload: unknown }> = [];
  const amqp = {
    connected: true,
    publish: async (exchange: string, routingKey: string, payload: unknown) => {
      published.push({ exchange, routingKey, payload });
      return true;
    },
  };

  beforeAll(async () => {
    db = await PgliteDb.create();

    @Global()
    @Module({
      providers: [
        { provide: Db, useValue: db },
        { provide: AmqpConnection, useValue: amqp },
      ],
      exports: [Db, AmqpConnection],
    })
    class TestInfraModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(loadConfig({})), TestInfraModule, BetsModule, LeaderboardModule],
      controllers: [TournamentController, DevProducerController],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();

    const consumer = app.get(BetsConsumer);
    for (const [betId, playerId, winAmount] of [
      ['b1', 'alice', '300'],
      ['b2', 'bob', '200'],
      ['b3', 'carol', '100'],
    ]) {
      await consumer.process(BET_SETTLED, betSettled({ betId, playerId, winAmount }).payload);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('GET /api/leaderboard: me only with X-Player-Id', async () => {
    const anon = await request(app.getHttpServer()).get('/api/leaderboard').expect(200);
    expect(anon.body.top).toHaveLength(3);
    expect(anon.body.me).toBeNull();

    const res = await request(app.getHttpServer()).get('/api/leaderboard').set('X-Player-Id', 'bob').expect(200);
    expect(res.body.me).toEqual({ playerId: 'bob', points: 200, rank: 2 });
  });

  it('rejects an empty or too long X-Player-Id', async () => {
    await request(app.getHttpServer()).get('/api/leaderboard').set('X-Player-Id', '  ').expect(400);
    await request(app.getHttpServer()).get('/api/leaderboard').set('X-Player-Id', 'x'.repeat(129)).expect(400);
  });

  it('POST /api/dev/events publishes the raw payload; /api/dev/simulate publishes a batch', async () => {
    published.length = 0;
    await request(app.getHttpServer())
      .post('/api/dev/events')
      .send({ routingKey: 'bet.rollback', payload: { betId: 'b1' } })
      .expect(202);
    expect(published).toEqual([{ exchange: 'bets', routingKey: 'bet.rollback', payload: { betId: 'b1' } }]);

    const sim = await request(app.getHttpServer()).post('/api/dev/simulate').send({ count: 10 }).expect(202);
    expect(sim.body.settled).toBeGreaterThanOrEqual(10);
    expect(published.length).toBe(1 + sim.body.published);

    await request(app.getHttpServer()).post('/api/dev/events').send({ routingKey: 'bet.other' }).expect(400);
    await request(app.getHttpServer()).post('/api/dev/simulate').send({ count: 0 }).expect(400);
  });

  it('GET /api/health checks both Postgres and RabbitMQ', async () => {
    const ok = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(ok.body).toEqual({ status: 'ok', checks: { postgres: 'ok', rabbitmq: 'ok' } });

    amqp.connected = false;
    try {
      const down = await request(app.getHttpServer()).get('/api/health').expect(503);
      expect(down.body).toEqual({ status: 'error', checks: { postgres: 'ok', rabbitmq: 'down' } });
    } finally {
      amqp.connected = true;
    }
  });
});
