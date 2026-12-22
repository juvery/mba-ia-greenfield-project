import { DataSource, EntitySchema, MigrationInterface } from 'typeorm';
import databaseConfig from '../config/database.config';
import { assertTestDatabase } from './test-database';

interface TestDataSourceOptions {
  migrations?: (new () => MigrationInterface)[];
}

export function createTestDataSource(
  entities: (string | (new () => object) | EntitySchema)[],
  options: TestDataSourceOptions = {},
): DataSource {
  const { migrations } = options;
  // Same configuration as the application, so both always use one database
  const { host, port, username, password, name } = databaseConfig();
  assertTestDatabase(name);
  return new DataSource({
    type: 'postgres',
    host,
    port,
    username,
    password,
    database: name,
    entities,
    // The tables come from the migrations, applied by global-setup.ts
    synchronize: false,
    ...(migrations !== undefined && { migrations, migrationsRun: false }),
  });
}

export async function cleanAllTables(dataSource: DataSource): Promise<void> {
  assertTestDatabase(dataSource.options.database);
  await dataSource.query('DELETE FROM "refresh_tokens"');
  await dataSource.query('DELETE FROM "verification_tokens"');
  await dataSource.query('DELETE FROM "videos"');
  await dataSource.query('DELETE FROM "channels"');
  await dataSource.query('DELETE FROM "users"');
}
