import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PersistenceConfig, StorageConfig } from '@/config/env';
import type { PhotoStorage } from '@/domain/product/photo';
import type { Clock } from '@/domain/shared/ports';
import { BunSqlClient } from './persistence/postgres/client/bun-sql-client';
import { DataApiClient } from './persistence/postgres/client/data-api-client';
import type { SqlClient } from './persistence/postgres/client/sql-client';
import { createPostgresPersistence } from './persistence/postgres/create-postgres-persistence';
import type { Persistence } from './persistence/shared/persistence';
import { createSqlitePersistence } from './persistence/sqlite/create-sqlite-persistence';
import { openDatabase } from './persistence/sqlite/database';
import { FilesystemPhotoStorage } from './storage/filesystem-photo-storage';
import { S3PhotoStorage } from './storage/s3-photo-storage';

/** Persistencia que se puede cerrar al apagar (conexión de SQLite, pool o cliente del SDK) */
export interface ClosablePersistence extends Persistence {
  close(): Promise<void>;
}

export interface Infrastructure {
  persistence: ClosablePersistence;
  photos: PhotoStorage;
}

/** Cliente de Postgres: la Data API (credenciales y región del entorno o del rol de Lambda) o una URL */
export function createSqlClient(config: Extract<PersistenceConfig, { kind: 'postgres' }>): SqlClient {
  if (config.client === 'url') return new BunSqlClient({ url: config.url });
  const { resourceArn, secretArn, database } = config;
  return new DataApiClient({ resourceArn, secretArn, database });
}

/** Persistencia del motor elegido, sin migrar: quien arranca llama a `migrate()` */
export function createPersistence(config: PersistenceConfig, clock: Clock): ClosablePersistence {
  if (config.kind === 'postgres') return createPostgresPersistence({ client: createSqlClient(config), clock });

  if (config.path !== ':memory:') mkdirSync(dirname(config.path), { recursive: true });
  const db = openDatabase(config.path);
  return { ...createSqlitePersistence({ db, clock }), close: async () => db.close() };
}

/**
 * Almacén de fotos elegido. En S3 las credenciales salen del entorno
 * (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`; en Lambda
 * las pone el rol de la función), nunca de la configuración.
 */
export function createPhotoStorage(config: StorageConfig): PhotoStorage {
  if (config.kind === 'filesystem') return new FilesystemPhotoStorage(config.dir);
  const { bucket, prefix, region, endpoint } = config;
  const client = new Bun.S3Client({ bucket, ...(region && { region }), ...(endpoint && { endpoint }) });
  return new S3PhotoStorage({ client, prefix });
}

/** Las implementaciones que eligen las variables de entorno (`PERSISTENCE`, `STORAGE`) */
export function createInfrastructure(
  { persistence, storage }: { persistence: PersistenceConfig; storage: StorageConfig },
  clock: Clock,
): Infrastructure {
  return { persistence: createPersistence(persistence, clock), photos: createPhotoStorage(storage) };
}
