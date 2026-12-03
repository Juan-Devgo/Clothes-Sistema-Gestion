import { describe, expect, test } from 'bun:test';
import { loadEnv } from '@/config/env';
import {
  createInfrastructure,
  createPersistence,
  createPhotoStorage,
  createSqlClient,
} from '@/infrastructure/create-infrastructure';
import { BunSqlClient } from '@/infrastructure/persistence/postgres/client/bun-sql-client';
import { DataApiClient } from '@/infrastructure/persistence/postgres/client/data-api-client';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';
import { S3PhotoStorage } from '@/infrastructure/storage/s3-photo-storage';
import { FixedClock } from '../support/fakes';

/** Nada aquí se conecta: los clientes de Postgres y S3 no hablan con la red hasta la primera consulta */

const ARN = {
  resourceArn: 'arn:aws:rds:us-east-1:123456789012:cluster:clothes',
  secretArn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:clothes-db',
  database: 'clothes',
};

describe('createInfrastructure', () => {
  test('con el entorno por defecto (base en memoria) arma SQLite y fotos en carpeta, y migra', async () => {
    const { persistence, photos } = createInfrastructure(loadEnv({ DATABASE_PATH: ':memory:' }), new FixedClock());
    try {
      expect(photos).toBeInstanceOf(FilesystemPhotoStorage);
      expect((await persistence.migrate()).length).toBeGreaterThan(0);
      expect(await persistence.locations.findAll()).toEqual([]);
    } finally {
      await persistence.close();
    }
  });

  test('con STORAGE=s3 las fotos van a S3', async () => {
    const env = loadEnv({ DATABASE_PATH: ':memory:', STORAGE: 's3', S3_BUCKET: 'fotos', AWS_REGION: 'us-east-1' });
    const { persistence, photos } = createInfrastructure(env, new FixedClock());
    await persistence.close();
    expect(photos).toBeInstanceOf(S3PhotoStorage);
  });
});

describe('createSqlClient', () => {
  test('data-api usa la RDS Data API', async () => {
    const client = createSqlClient({ kind: 'postgres', client: 'data-api', ...ARN });
    expect(client).toBeInstanceOf(DataApiClient);
    await client.close();
  });

  test('url usa Bun.sql', async () => {
    const client = createSqlClient({ kind: 'postgres', client: 'url', url: 'postgres://u:c@localhost:5432/clothes' });
    expect(client).toBeInstanceOf(BunSqlClient);
    await client.close();
  });
});

describe('createPersistence', () => {
  test('postgres arma la persistencia sin conectarse', async () => {
    const persistence = createPersistence({ kind: 'postgres', client: 'data-api', ...ARN }, new FixedClock());
    expect(typeof persistence.migrate).toBe('function');
    await persistence.close();
  });
});

describe('createPhotoStorage', () => {
  test('filesystem y s3 (con o sin endpoint y prefijo)', () => {
    expect(createPhotoStorage({ kind: 'filesystem', dir: 'data/photos' })).toBeInstanceOf(FilesystemPhotoStorage);
    expect(createPhotoStorage({ kind: 's3', bucket: 'fotos', region: 'us-east-1' })).toBeInstanceOf(S3PhotoStorage);
    expect(
      createPhotoStorage({ kind: 's3', bucket: 'fotos', endpoint: 'http://localhost:9000', prefix: 'fotos' }),
    ).toBeInstanceOf(S3PhotoStorage);
  });

  test('un prefijo inválido falla al arrancar', () => {
    expect(() => createPhotoStorage({ kind: 's3', bucket: 'fotos', prefix: '../x' })).toThrow('Prefijo de fotos inválido');
  });
});
