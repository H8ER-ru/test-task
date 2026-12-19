import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { Db } from '../database/db';
import { LEADERBOARD_SIZE } from '../leaderboard/leaderboard.service';

type CheckStatus = 'ok' | 'down';

@Controller()
export class TournamentController {
  private readonly logger = new Logger(TournamentController.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: Db,
    private readonly amqp: AmqpConnection,
  ) {}

  /** Параметры турнира: курсы, окно, флаги. Нужен UI, полезен для отладки. */
  @Get('tournament')
  info() {
    return {
      currencies: [...this.config.currencyRates].map(([code, rate]) => ({ code, rateToUsd: rate.toString() })),
      startsAt: this.config.tournament.startsAt?.toISOString() ?? null,
      endsAt: this.config.tournament.endsAt?.toISOString() ?? null,
      leaderboardSize: LEADERBOARD_SIZE,
      devProducerEnabled: this.config.devProducerEnabled,
    };
  }

  /**
   * Healthcheck для docker-compose / балансировщика: 200, если доступны и Postgres, и RabbitMQ,
   * иначе 503 с разбивкой по зависимостям. Без брокера сервис не получает события, без БД не отдаёт рейтинг.
   */
  @Get('health')
  async health() {
    const checks = { postgres: await this.checkPostgres(), rabbitmq: this.checkRabbitmq() };
    const status = Object.values(checks).every((c) => c === 'ok') ? 'ok' : 'error';
    if (status !== 'ok') throw new ServiceUnavailableException({ status, checks });
    return { status, checks };
  }

  private async checkPostgres(): Promise<CheckStatus> {
    try {
      await this.db.query('SELECT 1');
      return 'ok';
    } catch (err) {
      this.logger.warn(`health: postgres is down: ${(err as Error).message}`);
      return 'down';
    }
  }

  /** Соединение с брокером живо (amqp-connection-manager сам переподключается, пока его нет — down). */
  private checkRabbitmq(): CheckStatus {
    if (this.amqp.connected) return 'ok';
    this.logger.warn('health: rabbitmq connection is down');
    return 'down';
  }
}
