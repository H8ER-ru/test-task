import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG, AppConfig } from '../config/config';
import { dataSourceOptions } from './data-source-options';
import { Db, TypeOrmDb } from './db';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        ...dataSourceOptions(config.databaseUrl),
        migrationsRun: true,
        retryAttempts: 10,
        retryDelay: 2000,
      }),
    }),
  ],
  providers: [{ provide: Db, useClass: TypeOrmDb }],
  exports: [Db],
})
export class DatabaseModule {}
