import { DynamicModule, Module } from '@nestjs/common';
import { BetsModule } from './bets/bets.module';
import { AppConfig, loadConfig } from './config/config';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { LeaderboardModule } from './leaderboard/leaderboard.module';
import { MessagingModule } from './messaging/messaging.module';
import { DevProducerController } from './producer/dev-producer.controller';
import { TournamentController } from './tournament/tournament.controller';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig = loadConfig()): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(config), DatabaseModule, MessagingModule, BetsModule, LeaderboardModule],
      controllers: [TournamentController, ...(config.devProducerEnabled ? [DevProducerController] : [])],
    };
  }
}
