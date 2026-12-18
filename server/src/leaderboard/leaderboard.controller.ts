import { BadRequestException, Controller, Get, Headers } from '@nestjs/common';
import { Leaderboard, LeaderboardService } from './leaderboard.service';

export const PLAYER_ID_HEADER = 'x-player-id';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  @Get()
  get(@Headers(PLAYER_ID_HEADER) rawPlayerId?: string): Promise<Leaderboard> {
    return this.leaderboard.get(normalizePlayerId(rawPlayerId));
  }
}

export function normalizePlayerId(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const playerId = raw.trim();
  if (playerId.length === 0 || playerId.length > 128) {
    throw new BadRequestException('X-Player-Id must be 1-128 characters');
  }
  return playerId;
}
