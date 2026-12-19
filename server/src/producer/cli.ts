/**
 * CLI-продюсер тестовых событий. Работает без Nest, напрямую через amqplib.
 *
 *   npm run produce -- --count 1000 --players 50
 *   docker compose exec server node dist/producer/cli.js --count 1000
 *   npm run produce -- --settled '{"betId":"b1","playerId":"p1","currency":"EUR","stake":"10","winAmount":"25.5","settledAt":"2026-12-17T10:00:00Z"}'
 *   npm run produce -- --rollback b1
 */
import { parseArgs } from 'node:util';
import amqp from 'amqplib';
import { loadConfig } from '../config/config';
import { BETS_EXCHANGE } from '../messaging/topology';
import { DEFAULT_SIMULATION, OutgoingEvent, betRollback, generateEvents } from './event-generator';
import { BET_SETTLED } from '../bets/bet-events';

const HELP_MESSAGE = `Usage: produce [options]
  --count <n>            bets to simulate (default ${DEFAULT_SIMULATION.count})
  --players <n>          player pool size (default ${DEFAULT_SIMULATION.players})
  --win-rate <0..1>      share of winning bets (default ${DEFAULT_SIMULATION.winRate})
  --rollback-rate <0..1> share of bets rolled back (default ${DEFAULT_SIMULATION.rollbackRate})
  --duplicate-rate <0..1> share of settled events sent twice (default ${DEFAULT_SIMULATION.duplicateRate})
  --reorder-rate <0..1>  share of rollbacks sent before settled (default ${DEFAULT_SIMULATION.reorderRate})
  --settled <json>       publish one raw bet.settled payload instead of simulating
  --rollback <betId>     publish one bet.rollback instead of simulating
  --url <amqp-url>       broker url (default RABBITMQ_URL or amqp://guest:guest@localhost:5672)`;

function ratio(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`--${name} must be between 0 and 1`);
  return n;
}

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive integer`);
  return n;
}

async function main() {
  const { values } = parseArgs({
    options: {
      count: { type: 'string' },
      players: { type: 'string' },
      'win-rate': { type: 'string' },
      'rollback-rate': { type: 'string' },
      'duplicate-rate': { type: 'string' },
      'reorder-rate': { type: 'string' },
      settled: { type: 'string' },
      rollback: { type: 'string' },
      url: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP_MESSAGE);
    return;
  }

  const config = loadConfig();
  let events: OutgoingEvent[];
  if (values.settled) {
    events = [{ routingKey: BET_SETTLED, payload: JSON.parse(values.settled) as Record<string, unknown> }];
  } else if (values.rollback) {
    events = [betRollback(values.rollback)];
  } else {
    events = generateEvents({
      count: positiveInt(values.count, DEFAULT_SIMULATION.count, 'count'),
      players: positiveInt(values.players, DEFAULT_SIMULATION.players, 'players'),
      winRate: ratio(values['win-rate'], DEFAULT_SIMULATION.winRate, 'win-rate'),
      rollbackRate: ratio(values['rollback-rate'], DEFAULT_SIMULATION.rollbackRate, 'rollback-rate'),
      duplicateRate: ratio(values['duplicate-rate'], DEFAULT_SIMULATION.duplicateRate, 'duplicate-rate'),
      reorderRate: ratio(values['reorder-rate'], DEFAULT_SIMULATION.reorderRate, 'reorder-rate'),
      rates: config.currencyRates,
    });
  }

  const connection = await amqp.connect(values.url ?? config.rabbitmqUrl);
  try {
    const channel = await connection.createConfirmChannel();
    await channel.assertExchange(BETS_EXCHANGE, 'topic', { durable: true });
    for (const e of events) {
      channel.publish(BETS_EXCHANGE, e.routingKey, Buffer.from(JSON.stringify(e.payload)), {
        persistent: true,
        contentType: 'application/json',
      });
    }
    await channel.waitForConfirms();
    const counts = events.reduce<Record<string, number>>((acc, e) => {
      acc[e.routingKey] = (acc[e.routingKey] ?? 0) + 1;
      return acc;
    }, {});
    console.log(`Published ${events.length} events to "${BETS_EXCHANGE}":`, counts);
  } finally {
    await connection.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
