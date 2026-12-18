import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitSchema1765900000000 implements MigrationInterface {
  name = 'InitSchema1765900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Журнал ставок. Строка — источник правды для идемпотентности (bet_id) и для rollback (points, rate_to_usd).
    // Строка со status='rolled_back' и player_id IS NULL — «надгробие»: rollback пришёл раньше settled.
    await queryRunner.query(`
      CREATE TABLE bets (
        bet_id          text PRIMARY KEY,
        player_id       text,
        currency        text,
        stake           numeric(30, 8),
        win_amount      numeric(30, 8),
        rate_to_usd     numeric(30, 12),
        win_amount_usd  numeric(40, 12),
        points          bigint NOT NULL DEFAULT 0 CHECK (points >= 0),
        status          text NOT NULL CHECK (status IN ('settled', 'rolled_back')),
        settled_at      timestamptz,
        rolled_back_at  timestamptz,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT bets_settled_has_data CHECK (
          status <> 'settled' OR (player_id IS NOT NULL AND currency IS NOT NULL AND settled_at IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(`CREATE INDEX bets_player_id_idx ON bets (player_id)`);

    // Агрегат очков. Обновляется в той же транзакции, что и bets, атомарным points = points ± x.
    // reached_at — когда игрок последний раз увеличил счёт: тай-брейк «кто раньше набрал».
    await queryRunner.query(`
      CREATE TABLE player_scores (
        player_id   text PRIMARY KEY,
        points      bigint NOT NULL DEFAULT 0 CHECK (points >= 0),
        reached_at  timestamptz NOT NULL,
        updated_at  timestamptz NOT NULL
      )
    `);
    // Частичный индекс точно под сортировку лидерборда: топ-N и подсчёт позиции идут по нему.
    await queryRunner.query(`
      CREATE INDEX player_scores_ranking_idx
        ON player_scores (points DESC, reached_at ASC, player_id ASC)
        WHERE points > 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE player_scores`);
    await queryRunner.query(`DROP TABLE bets`);
  }
}
