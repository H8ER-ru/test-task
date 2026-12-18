import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export type Row = Record<string, unknown>;

export interface SqlRunner {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}

export type IsolationLevel = 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

/**
 * Абстракция над БД. Сервисы зависят от неё, а не от TypeORM напрямую.
 * Абстрактный класс используется и как DI-токен.
 */
export abstract class Db implements SqlRunner {
  abstract query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  abstract transaction<T>(fn: (tx: SqlRunner) => Promise<T>, isolation?: IsolationLevel): Promise<T>;
}

@Injectable()
export class TypeOrmDb extends Db {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]> {
    const qr = this.dataSource.createQueryRunner();
    try {
      return (await qr.query(sql, params, true)).records as T[];
    } finally {
      await qr.release();
    }
  }

  async transaction<T>(fn: (tx: SqlRunner) => Promise<T>, isolation: IsolationLevel = 'READ COMMITTED'): Promise<T> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction(isolation);
    try {
      const tx: SqlRunner = {
        query: async <R extends Row = Row>(sql: string, params?: unknown[]) =>
          (await qr.query(sql, params, true)).records as R[],
      };
      const result = await fn(tx);
      await qr.commitTransaction();
      return result;
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }
}
