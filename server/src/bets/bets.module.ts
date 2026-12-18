import { Module } from '@nestjs/common';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { BetsConsumer } from './bets.consumer';
import { BetsService } from './bets.service';

@Module({
  imports: [LeaderboardModule],
  providers: [BetsService, BetsConsumer],
  exports: [BetsService],
})
export class BetsModule {}
