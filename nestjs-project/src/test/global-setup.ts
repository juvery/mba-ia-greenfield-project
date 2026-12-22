import 'dotenv/config';
import { DataSource } from 'typeorm';
import databaseConfig from '../config/database.config';
import { ALL_MIGRATIONS } from './all-migrations';
import { createTestDataSource } from './create-test-data-source';
import { TEST_DATABASE } from './test-database';

/**
 * Runs once before each Jest command, unit/integration or e2e: recreates the
 * test database and applies the migrations, so no suite depends on another nor
 * on what an earlier run left behind.
 */
export default async function globalSetup(): Promise<void> {
  process.env.DB_NAME = TEST_DATABASE;
  const { host, port, username, password } = databaseConfig();

  // PostgreSQL only drops a database from a connection to another one;
  // `postgres` is its maintenance database, so the development one is not used
  const server = new DataSource({
    type: 'postgres',
    host,
    port,
    username,
    password,
    database: 'postgres',
  });
  await server.initialize();
  try {
    // Fails if another test run is still connected, instead of breaking it
    await server.query(`DROP DATABASE IF EXISTS "${TEST_DATABASE}"`);
    await server.query(`CREATE DATABASE "${TEST_DATABASE}"`);
  } finally {
    await server.destroy();
  }

  const testDatabase = createTestDataSource([], {
    synchronize: false,
    migrations: ALL_MIGRATIONS,
  });
  await testDatabase.initialize();
  try {
    // TypeORM only installs it by itself when it knows an entity with uuid
    await testDatabase.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await testDatabase.runMigrations();
  } finally {
    await testDatabase.destroy();
  }
}
