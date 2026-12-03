import { createApp } from '@/api/app';
import type { Env } from '@/config/env';
import { buildContainer } from '@/container';
import { createInfrastructure, type ClosablePersistence } from '@/infrastructure/create-infrastructure';
import { createMailer } from '@/infrastructure/mail/create-mailer';
import { SystemClock } from '@/infrastructure/system/system-clock';

export interface BootstrapOptions {
  /** Cookie `Secure`; por defecto, solo en producción. Lambda (detrás de CloudFront, HTTPS) la fuerza. */
  secureCookies?: boolean;
}

export interface ConfiguredApp {
  app: ReturnType<typeof createApp>;
  /** Para migrar aparte (acción `migrate` de Lambda) o cerrar al apagar */
  persistence: ClosablePersistence;
}

/**
 * Arma la aplicación completa desde el entorno, igual para `Bun.serve` (local)
 * y Lambda: infraestructura elegida por las variables, migraciones (si
 * `RUN_MIGRATIONS_ON_START`), correo, contenedor y app Hono.
 */
export async function createConfiguredApp(env: Env, options: BootstrapOptions = {}): Promise<ConfiguredApp> {
  const clock = new SystemClock();
  // PERSISTENCE y STORAGE eligen el motor y el almacén; por defecto, SQLite y una carpeta local
  const { persistence, photos } = createInfrastructure(env, clock);

  if (env.RUN_MIGRATIONS_ON_START) {
    const applied = await persistence.migrate();
    if (applied.length > 0) console.log(`Migraciones aplicadas: ${applied.join(', ')}`);
  }

  const mailer = createMailer(env);
  if (!env.SMTP_HOST || !env.SMTP_FROM) {
    console.warn('Sin SMTP_HOST o remitente: los correos (y sus códigos) se escriben en la consola.');
  }

  const container = buildContainer({
    persistence,
    clock,
    photos,
    auth: { mailer },
    config: {
      ...(env.ADMIN_EMAIL && { adminEmail: env.ADMIN_EMAIL }),
      sessionTtlMs: env.SESSION_TTL_HOURS * 60 * 60_000,
    },
  });

  const app = createApp(container, {
    secureCookies: options.secureCookies ?? env.NODE_ENV === 'production',
    ...(env.originVerify && { originVerify: env.originVerify }),
  });
  return { app, persistence };
}
