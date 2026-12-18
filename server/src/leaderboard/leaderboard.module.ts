import { Module } from '@nestjs/common';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardGateway } from './leaderboard.gateway';
import { LeaderboardService } from './leaderboard.service';
import { ScoreChanges } from './score-changes';

@Module({
  controllers: [LeaderboardController],
  providers: [LeaderboardService, LeaderboardGateway, ScoreChanges],
  exports: [ScoreChanges],
})
export class LeaderboardModule {}
