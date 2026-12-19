import { AmqpConnection, Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import {
  BETS_DLX,
  BETS_EXCHANGE,
  BETS_QUEUE,
  BETS_RETRY_QUEUE,
  ORIGINAL_ROUTING_KEY_HEADER,
  RETRY_ATTEMPT_HEADER,
} from '../messaging/topology';
import { BET_ROLLBACK, BET_SETTLED, parseBetRollback, parseBetSettled } from './bet-events';
import { BetsService } from './bets.service';
import { UnprocessableEventError } from './points';

/** Решение process(): повторить сообщение через retry-очередь, это будет повтор номер `attempt`. */
export class RetryLater {
  constructor(readonly attempt: number) {}
}

export type ConsumeResult = void | Nack | RetryLater;

/**
 * Одна очередь на оба типа событий: settled и rollback одной ставки идут через один поток,
 * и их не нужно синхронизировать между очередями. Тип события определяется routing key.
 *
 * Подтверждение:
 * - успех или дубль → ack;
 * - невалидное сообщение / неизвестная валюта / переполнение очков → nack без requeue → DLQ (повтор не поможет);
 * - прочие ошибки (БД недоступна и т.п.) → копия в retry-очередь с задержкой RABBITMQ_RETRY_DELAY_MS
 *   и ack оригинала; после RABBITMQ_MAX_RETRIES повторов → DLQ.
 */
@Injectable()
export class BetsConsumer {
  private readonly logger = new Logger(BetsConsumer.name);

  constructor(
    private readonly bets: BetsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly amqp: AmqpConnection,
  ) {}

  @RabbitSubscribe({
    exchange: BETS_EXCHANGE,
    routingKey: [BET_SETTLED, BET_ROLLBACK],
    queue: BETS_QUEUE,
    queueOptions: { durable: true, deadLetterExchange: BETS_DLX },
    // Не-JSON придёт сюда как есть и уйдёт в DLQ через валидацию, а не упадёт в библиотеке.
    allowNonJsonMessages: true,
  })
  async handle(payload: unknown, amqpMsg: ConsumeMessage): Promise<Nack | void> {
    const headers: Record<string, unknown> = amqpMsg.properties.headers ?? {};
    const original = headers[ORIGINAL_ROUTING_KEY_HEADER];
    const routingKey = typeof original === 'string' ? original : amqpMsg.fields.routingKey;
    const attempt = Number(headers[RETRY_ATTEMPT_HEADER]) || 0;

    const result = await this.process(routingKey, payload, attempt);
    if (!(result instanceof RetryLater)) return result;
    return this.scheduleRetry(amqpMsg, routingKey, result.attempt);
  }

  /**
   * Отделено от декоратора, чтобы тестировать без брокера.
   * `attempt` — сколько повторов уже было (0 для исходного сообщения).
   */
  async process(routingKey: string, payload: unknown, attempt = 0): Promise<ConsumeResult> {
    try {
      switch (routingKey) {
        case BET_SETTLED: {
          const parsed = parseBetSettled(payload);
          if (!parsed.ok) return this.reject(routingKey, payload, parsed.error);
          const outcome = await this.bets.settle(parsed.event);
          this.logger.log(`${routingKey} ${parsed.event.betId} player=${parsed.event.playerId}: ${outcome}`);
          return;
        }
        case BET_ROLLBACK: {
          const parsed = parseBetRollback(payload);
          if (!parsed.ok) return this.reject(routingKey, payload, parsed.error);
          const outcome = await this.bets.rollback(parsed.event);
          this.logger.log(`${routingKey} ${parsed.event.betId}: ${outcome}`);
          return;
        }
        default:
          return this.reject(routingKey, payload, `unexpected routing key "${routingKey}"`);
      }
    } catch (err) {
      if (err instanceof UnprocessableEventError) {
        return this.reject(routingKey, payload, err.message);
      }
      const message = err instanceof Error ? err.message : String(err);
      const { rabbitmqMaxRetries: max, rabbitmqRetryDelayMs: delay } = this.config;
      if (attempt < max) {
        this.logger.warn(`${routingKey}: processing failed, retry ${attempt + 1}/${max} in ${delay} ms: ${message}`);
        return new RetryLater(attempt + 1);
      }
      this.logger.error(`${routingKey}: processing failed after ${attempt} retries, sending to DLQ: ${message}`);
      return new Nack(false);
    }
  }

  private async scheduleRetry(msg: ConsumeMessage, routingKey: string, attempt: number): Promise<Nack | void> {
    try {
      await this.amqp.publish('', BETS_RETRY_QUEUE, msg.content, {
        persistent: true,
        contentType: msg.properties.contentType as string | undefined,
        expiration: String(this.config.rabbitmqRetryDelayMs),
        headers: {
          ...withoutDeathHeaders(msg.properties.headers),
          [RETRY_ATTEMPT_HEADER]: attempt,
          [ORIGINAL_ROUTING_KEY_HEADER]: routingKey,
        },
      });
    } catch (err) {
      this.logger.error(`${routingKey}: failed to schedule retry, requeue: ${(err as Error).message}`);
      return new Nack(true);
    }
  }

  private reject(routingKey: string, payload: unknown, reason: string): Nack {
    const preview = typeof payload === 'string' ? payload : JSON.stringify(payload);
    this.logger.warn(`${routingKey}: rejected to DLQ: ${reason}; payload=${preview?.slice(0, 500)}`);
    return new Nack(false);
  }
}

// x-death и подобные заголовки ставит сам RabbitMQ
function withoutDeathHeaders(headers: Record<string, unknown> | undefined): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([k]) => !/^x-(death|first-death-|last-death-)/.test(k)),
  );
}
