import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import { BETS_DLX, BETS_EXCHANGE, BETS_QUEUE } from '../messaging/topology';
import { BET_ROLLBACK, BET_SETTLED, parseBetRollback, parseBetSettled } from './bet-events';
import { BetsService } from './bets.service';
import { UnknownCurrencyError } from './points';

/**
 * Одна очередь на оба типа событий: settled и rollback одной ставки идут через один поток,
 * и их не нужно синхронизировать между очередями. Тип события определяется routing key.
 *
 * Подтверждение:
 * - успех или дубль → ack;
 * - невалидное сообщение / неизвестная валюта → nack без requeue → DLQ (повтор не поможет);
 * - прочие ошибки (БД недоступна и т.п.) → один requeue, при повторной неудаче → DLQ.
 */
@Injectable()
export class BetsConsumer {
  private readonly logger = new Logger(BetsConsumer.name);

  constructor(private readonly bets: BetsService) {}

  @RabbitSubscribe({
    exchange: BETS_EXCHANGE,
    routingKey: [BET_SETTLED, BET_ROLLBACK],
    queue: BETS_QUEUE,
    queueOptions: { durable: true, deadLetterExchange: BETS_DLX },
    // Не-JSON придёт сюда как есть и уйдёт в DLQ через валидацию, а не упадёт в библиотеке.
    allowNonJsonMessages: true,
  })
  async handle(payload: unknown, amqpMsg: ConsumeMessage): Promise<Nack | void> {
    return this.process(amqpMsg.fields.routingKey, payload, amqpMsg.fields.redelivered);
  }

  /** Отделено от декоратора, чтобы тестировать без брокера. */
  async process(routingKey: string, payload: unknown, redelivered = false): Promise<Nack | void> {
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
      if (err instanceof UnknownCurrencyError) {
        return this.reject(routingKey, payload, err.message);
      }
      const message = err instanceof Error ? err.message : String(err);
      if (!redelivered) {
        this.logger.warn(`${routingKey}: processing failed, requeue once: ${message}`);
        return new Nack(true);
      }
      this.logger.error(`${routingKey}: processing failed again, sending to DLQ: ${message}`);
      return new Nack(false);
    }
  }

  private reject(routingKey: string, payload: unknown, reason: string): Nack {
    const preview = typeof payload === 'string' ? payload : JSON.stringify(payload);
    this.logger.warn(`${routingKey}: rejected to DLQ: ${reason}; payload=${preview?.slice(0, 500)}`);
    return new Nack(false);
  }
}
