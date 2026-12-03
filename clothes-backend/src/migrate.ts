import { loadEnv } from '@/config/env';
import { createPersistence } from '@/infrastructure/create-infrastructure';
import { SystemClock } from '@/infrastructure/system/system-clock';

/**
 * `bun run db:migrate`: aplica las migraciones pendientes del motor que eligen
 * las mismas variables que la API (`PERSISTENCE`, `DATABASE_PATH`,
 * `POSTGRES_CLIENT`, `AURORA_*`, `POSTGRES_URL`).
 */
const env = loadEnv();
const persistence = createPersistence(env.persistence, new SystemClock());

try {
  const applied = await persistence.migrate();
  console.log(applied.length > 0 ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base ya estaba al día.');
} finally {
  await persistence.close();
}
