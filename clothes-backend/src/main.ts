import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from '@/api/app';
import { loadEnv } from '@/config/env';
import { buildContainer } from '@/container';
import { createMailer } from '@/infrastructure/mail/create-mailer';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';

const env = loadEnv();

if (env.DATABASE_PATH !== ':memory:') mkdirSync(dirname(env.DATABASE_PATH), { recursive: true });

const db = openDatabase(env.DATABASE_PATH);
const applied = migrate(db);
if (applied.length > 0) console.log(`Migraciones aplicadas: ${applied.join(', ')}`);

const mailer = createMailer(env);
if (!env.SMTP_HOST || !env.SMTP_FROM) {
  console.warn('Sin SMTP_HOST o remitente: los correos (y sus códigos) se escriben en la consola.');
}

const container = buildContainer({
  db,
  photos: new FilesystemPhotoStorage(env.PHOTOS_DIR),
  auth: { mailer },
  config: {
    ...(env.ADMIN_EMAIL && { adminEmail: env.ADMIN_EMAIL }),
    sessionTtlMs: env.SESSION_TTL_HOURS * 60 * 60_000,
  },
});

const app = createApp(container, { secureCookies: env.NODE_ENV === 'production' });

const server = Bun.serve({ port: env.PORT, fetch: app.fetch });

console.log(`API escuchando en ${server.url}`);
