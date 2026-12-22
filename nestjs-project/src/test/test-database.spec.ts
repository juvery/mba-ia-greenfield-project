import { DataSource } from 'typeorm';
import databaseConfig from '../config/database.config';
import {
  cleanAllTables,
  createTestDataSource,
} from './create-test-data-source';

describe('test database protection', () => {
  const originalName = process.env.DB_NAME;

  afterEach(() => {
    process.env.DB_NAME = originalName;
  });

  it('should point the application and the test helpers to the same test database', () => {
    expect(databaseConfig().name).toBe('streamtube_test');
    expect(createTestDataSource([]).options.database).toBe('streamtube_test');
  });

  it('should leave the tables to the migrations', () => {
    expect(createTestDataSource([]).options.synchronize).toBe(false);
  });

  it.each(['streamtube', 'production', ''])(
    'should refuse to open a data source on %j',
    (name) => {
      process.env.DB_NAME = name;

      expect(() => createTestDataSource([])).toThrow('Refusing');
    },
  );

  it('should refuse to clean another database before running any query', async () => {
    const query = jest.fn();
    const development = {
      options: { database: 'streamtube' },
      query,
    } as unknown as DataSource;

    await expect(cleanAllTables(development)).rejects.toThrow('Refusing');
    expect(query).not.toHaveBeenCalled();
  });
});
