import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { BadRequestException, Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { BET_ROLLBACK, BET_SETTLED } from '../bets/bet-events';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { BETS_EXCHANGE } from '../messaging/topology';
import { DEFAULT_SIMULATION, OutgoingEvent, generateEvents } from './event-generator';

const publishSchema = z.object({
  routingKey: z.enum([BET_SETTLED, BET_ROLLBACK]),
  payload: z.unknown(),
});

const ratio = z.number().min(0).max(1);
const simulateSchema = z.object({
  count: z.number().int().min(1).max(10_000).default(DEFAULT_SIMULATION.count),
  players: z.number().int().min(1).max(100_000).default(DEFAULT_SIMULATION.players),
  winRate: ratio.default(DEFAULT_SIMULATION.winRate),
  rollbackRate: ratio.default(DEFAULT_SIMULATION.rollbackRate),
  duplicateRate: ratio.default(DEFAULT_SIMULATION.duplicateRate),
  reorderRate: ratio.default(DEFAULT_SIMULATION.reorderRate),
});

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new BadRequestException(z.prettifyError(r.error));
  return r.data;
}

/**
 * Dev-продюсер для UI: публикует события в тот же exchange, что и внешний продюсер.
 * Регистрируется только при DEV_PRODUCER_ENABLED=true.
 */
@Controller('dev')
export class DevProducerController {
  constructor(
    private readonly amqp: AmqpConnection,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('events')
  @HttpCode(202)
  async publishOne(@Body() body: unknown) {
    const { routingKey, payload } = parse(publishSchema, body);
    await this.publish([{ routingKey, payload: payload as Record<string, unknown> }]);
    return { published: 1, routingKey, payload };
  }

  @Post('simulate')
  @HttpCode(202)
  async simulate(@Body() body: unknown) {
    const opts = parse(simulateSchema, body);
    const events = generateEvents({ ...opts, rates: this.config.currencyRates });
    await this.publish(events);
    return {
      published: events.length,
      settled: events.filter((e) => e.routingKey === BET_SETTLED).length,
      rollback: events.filter((e) => e.routingKey === BET_ROLLBACK).length,
    };
  }

  private async publish(events: OutgoingEvent[]) {
    for (const e of events) {
      await this.amqp.publish(BETS_EXCHANGE, e.routingKey, e.payload, {
        persistent: true,
        contentType: 'application/json',
      });
    }
  }
}
