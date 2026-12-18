import { Controller, Get, Inject } from '@nestjs/common';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { Db } from '../database/db';
import { LEADERBOARD_SIZE } from '../leaderboard/leaderboard.service';

@Controller()
export class TournamentController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: Db,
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

  @Get('health')
  async health() {
    await this.db.query('SELECT 1');
    return { status: 'ok' };
  }
}
