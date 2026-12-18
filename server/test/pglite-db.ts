import { PGlite } from '@electric-sql/pglite';
import type { QueryRunner } from 'typeorm';
import { Db, IsolationLevel, Row, SqlRunner } from '../src/database/db';
import { MIGRATIONS } from '../src/database/data-source-options';


export class PgliteDb extends Db {
  private constructor(readonly pg: PGlite) {
    super();
  }

  static async create(): Promise<PgliteDb> {
    const pg = await PGlite.create();
    const runner = { query: (sql: string) => pg.exec(sql) } as unknown as QueryRunner;
    for (const Migration of MIGRATIONS) {
      await new Migration().up(runner);
    }
    return new PgliteDb(pg);
  }

  async query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]> {
    return (await this.pg.query<T>(sql, params as any[])).rows;
  }

  async transaction<T>(fn: (tx: SqlRunner) => Promise<T>, isolation?: IsolationLevel): Promise<T> {
    return this.pg.transaction(async (tx) => {
      if (isolation) await tx.exec(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
      return fn({ query: async <R extends Row = Row>(sql: string, params?: unknown[]) => (await tx.query<R>(sql, params as any[])).rows });
    });
  }

  async close() {
    await this.pg.close();
  }
}
