import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { Db } from '../database/db';
import { TtlCache } from './ttl-cache';

export const LEADERBOARD_SIZE = 100;

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  points: number;
}

export interface PlayerPosition {
  playerId: string;
  points: number;
  rank: number | null;
}

export interface Leaderboard {
  top: LeaderboardEntry[];
  me: PlayerPosition | null;
}

@Injectable()
export class LeaderboardService {
  private readonly topCache: TtlCache<readonly LeaderboardEntry[]>;

  constructor(
    private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.topCache = new TtlCache(config.leaderboardCacheTtlMs);
  }

  /** Сбросить кэш топа: следующий get() прочитает БД. Нужен, когда точно известно, что очки изменились. */
  invalidateTop(): void {
    this.topCache.invalidate();
  }

  async get(playerId?: string, limit = LEADERBOARD_SIZE): Promise<Leaderboard> {
    const cached = limit === LEADERBOARD_SIZE ? await this.topCache.get(() => this.loadTop(limit)) : await this.loadTop(limit);
    const top = cached.map((e) => ({ ...e }));

    if (playerId === undefined) return { top, me: null };

    const fromTop = top.find((e) => e.playerId === playerId);
    if (fromTop) return { top, me: { ...fromTop } };

    return { top, me: await this.loadPosition(playerId) };
  }

  private async loadTop(limit: number): Promise<readonly LeaderboardEntry[]> {
    const rows = await this.db.query<{ player_id: string; points: string | number }>(
      `SELECT player_id, points
         FROM player_scores
        WHERE points > 0
        ORDER BY points DESC, reached_at ASC, player_id ASC
        LIMIT $1`,
      [limit],
    );
    return Object.freeze(rows.map((r, i) => Object.freeze({ rank: i + 1, playerId: r.player_id, points: Number(r.points) })));
  }

  private async loadPosition(playerId: string): Promise<PlayerPosition> {
    const [row] = await this.db.query<{ points: string | number; above: string | number | null }>(
      `SELECT p.points,
              CASE WHEN p.points > 0 THEN (
                SELECT count(*)
                  FROM player_scores o
                 WHERE o.points > 0
                   AND (o.points > p.points
                        OR (o.points = p.points AND (o.reached_at, o.player_id) < (p.reached_at, p.player_id)))
              ) END AS above
         FROM player_scores p
        WHERE p.player_id = $1`,
      [playerId],
    );
    if (!row) return { playerId, points: 0, rank: null };
    const rank = row.above === null ? null : Number(row.above) + 1;
    return { playerId, points: Number(row.points), rank };
  }
}
