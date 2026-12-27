/**
 * Test-only replacement for expo-sqlite, backed by Node's built-in SQLite.
 * Every openDatabaseAsync call returns a new empty in-memory database.
 */
export function createInMemorySqlite() {
  const { DatabaseSync } = require('node:sqlite');

  return {
    openDatabaseAsync: jest.fn(async () => {
      const db = new DatabaseSync(':memory:');

      return {
        execAsync: async (sql: string) => db.exec(sql),
        runAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).run(...params),
        getAllAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).all(...params),
        getFirstAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).get(...params) ?? null,
        withTransactionAsync: async (callback: () => Promise<void>) => {
          db.exec('BEGIN');
          try {
            await callback();
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        },
        closeAsync: async () => db.close(),
      };
    }),
  };
}
