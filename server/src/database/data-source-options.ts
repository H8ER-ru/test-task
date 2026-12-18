import { DataSourceOptions } from 'typeorm';
import { InitSchema1765900000000 } from './migrations/1765900000000-InitSchema';

export const MIGRATIONS = [InitSchema1765900000000];

export function dataSourceOptions(databaseUrl: string): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: [],
    migrations: MIGRATIONS,
    migrationsTableName: 'migrations',
    migrationsTransactionMode: 'each',
    synchronize: false,
    logging: ['error', 'warn', 'migration'],
    extra: { max: 20 },
  };
}
