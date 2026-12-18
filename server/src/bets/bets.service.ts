import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { Db, SqlRunner } from '../database/db';
import { ScoreChanges } from '../leaderboard/score-changes';
import { BetRollbackEvent, BetSettledEvent } from './bet-events';
import { calculatePoints } from './points';

export type SettleOutcome =
  /** Ставка записана, очки начислены (возможно 0). */
  | 'applied'
  /** Ставка с таким betId уже обработана: повторная доставка. */
  | 'duplicate'
  /** Rollback пришёл раньше: данные ставки сохранены для аудита, очки не начислены. */
  | 'already_rolled_back';

export type RollbackOutcome =
  /** Очки ставки списаны. */
  | 'rolled_back'
  /** Ставки ещё нет: сохранено «надгробие», будущий settled будет проигнорирован. */
  | 'tombstoned'
  /** Ставка уже отменена: повторная доставка. */
  | 'already_rolled_back';

@Injectable()
export class BetsService {
  private readonly logger = new Logger(BetsService.name);

  constructor(
    private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly scoreChanges: ScoreChanges,
  ) {}

  /**
   * Обработка bet.settled. Одна транзакция: запись ставки + инкремент очков игрока.
   * Идемпотентность через PK bet_id: INSERT ... ON CONFLICT DO NOTHING. При конкурентной
   * обработке одного betId вторая транзакция ждёт коммита первой и видит конфликт.
   */
  async settle(event: BetSettledEvent): Promise<SettleOutcome> {
    // Бросает UnknownCurrencyError до любых записей в БД.
    const calc = calculatePoints(event.winAmount, event.currency, this.config.currencyRates);
    const points = this.isWithinTournament(event.settledAt) ? calc.points : 0;
    const params = [
      event.betId,
      event.playerId,
      event.currency,
      event.stake.toFixed(),
      event.winAmount.toFixed(),
      calc.rateToUsd.toFixed(),
      calc.winAmountUsd.toFixed(),
      String(points),
      event.settledAt.toISOString(),
    ];

    const outcome = await this.db.transaction<SettleOutcome>(async (tx) => {
      const inserted = await tx.query(
        `INSERT INTO bets (bet_id, player_id, currency, stake, win_amount, rate_to_usd, win_amount_usd,
                           points, status, settled_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'settled', $9)
         ON CONFLICT (bet_id) DO NOTHING
         RETURNING bet_id`,
        params,
      );

      if (inserted.length === 1) {
        await this.addPoints(tx, event.playerId, points);
        return 'applied';
      }

      // Конфликт: либо дубль, либо ранее пришёл rollback («надгробие» без данных).
      // Заполняем надгробие данными ставки для аудита, очки не начисляем.
      const filled = await tx.query(
        `UPDATE bets
            SET player_id = $2, currency = $3, stake = $4, win_amount = $5, rate_to_usd = $6,
                win_amount_usd = $7, points = $8, settled_at = $9, updated_at = now()
          WHERE bet_id = $1 AND status = 'rolled_back' AND player_id IS NULL
          RETURNING bet_id`,
        params,
      );
      if (filled.length === 1) return 'already_rolled_back';

      const [existing] = await tx.query<{ player_id: string; status: string }>(
        `SELECT player_id, status FROM bets WHERE bet_id = $1`,
        [event.betId],
      );
      if (existing && existing.player_id !== event.playerId) {
        // Один betId у разных игроков — ошибка продюсера. Первое событие побеждает, второе только логируем.
        this.logger.warn(
          `bet ${event.betId}: duplicate settled with different playerId (${existing.player_id} vs ${event.playerId}), ignored`,
        );
      }
      return existing?.status === 'rolled_back' ? 'already_rolled_back' : 'duplicate';
    });
    // Уведомляем только после коммита: подписчики перечитают рейтинг и увидят новые очки.
    if (outcome === 'applied') this.scoreChanges.notify();
    return outcome;
  }

  /**
   * Обработка bet.rollback одним атомарным upsert'ом:
   * - ставки нет → вставляем надгробие (player_id IS NULL);
   * - ставка settled → помечаем rolled_back и получаем её очки для списания;
   * - уже rolled_back → WHERE не выполняется, RETURNING пуст.
   * Порядок блокировок (bets → player_scores) тот же, что и в settle, поэтому дедлоков нет.
   */
  async rollback(event: BetRollbackEvent): Promise<RollbackOutcome> {
    const outcome = await this.db.transaction<RollbackOutcome>(async (tx) => {
      const rows = await tx.query<{ player_id: string | null; points: string | number }>(
        `INSERT INTO bets (bet_id, status, rolled_back_at)
         VALUES ($1, 'rolled_back', COALESCE($2::timestamptz, now()))
         ON CONFLICT (bet_id) DO UPDATE
           SET status = 'rolled_back', rolled_back_at = EXCLUDED.rolled_back_at, updated_at = now()
           WHERE bets.status = 'settled'
         RETURNING player_id, points`,
        [event.betId, event.rolledBackAt?.toISOString() ?? null],
      );

      if (rows.length === 0) return 'already_rolled_back';
      const [row] = rows;
      if (row.player_id === null) return 'tombstoned';

      const points = Number(row.points);
      if (points > 0) {
        await tx.query(
          `UPDATE player_scores SET points = points - $2, updated_at = clock_timestamp() WHERE player_id = $1`,
          [row.player_id, String(points)],
        );
      }
      return 'rolled_back';
    });
    if (outcome === 'rolled_back') this.scoreChanges.notify();
    return outcome;
  }

  private async addPoints(tx: SqlRunner, playerId: string, points: number): Promise<void> {
    // Строка игрока создаётся и при 0 очков: игрок «участвует», но в рейтинг не попадает.
    // reached_at двигаем только при росте счёта: при равенстве очков выше тот, кто набрал их раньше.
    await tx.query(
      `INSERT INTO player_scores (player_id, points, reached_at, updated_at)
       VALUES ($1, $2, clock_timestamp(), clock_timestamp())
       ON CONFLICT (player_id) DO UPDATE SET
         points = player_scores.points + EXCLUDED.points,
         reached_at = CASE WHEN EXCLUDED.points > 0 THEN EXCLUDED.reached_at ELSE player_scores.reached_at END,
         updated_at = EXCLUDED.updated_at`,
      [playerId, String(points)],
    );
  }

  private isWithinTournament(settledAt: Date): boolean {
    const { startsAt, endsAt } = this.config.tournament;
    if (startsAt && settledAt < startsAt) return false;
    if (endsAt && settledAt >= endsAt) return false;
    return true;
  }
}
