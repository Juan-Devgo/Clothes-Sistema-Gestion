import nodemailer from 'nodemailer';
import type { Env } from '@/config/env';
import type { Mailer } from '@/domain/shared/ports';
import { ConsoleMailer } from './console-mailer';
import { SmtpMailer } from './smtp-mailer';

type MailEnv = Pick<Env, 'SMTP_PORT' | 'SMTP_SECURE'> &
  Partial<Pick<Env, 'SMTP_HOST' | 'SMTP_USERNAME' | 'SMTP_PASSWORD' | 'SMTP_FROM'>>;

/** Puerto de envío con STARTTLS (el de SES y la mayoría de proveedores) */
const SUBMISSION_PORT = 587;

/**
 * Transporte SMTP. En el puerto 587 se exige STARTTLS: si el servidor no lo
 * ofrece, no se envían las credenciales en claro. Los tiempos máximos de
 * nodemailer (minutos) superan una invocación de Lambda: mejor un error claro
 * que un corte.
 */
export function smtpTransport(env: MailEnv & { SMTP_HOST: string }) {
  const auth =
    env.SMTP_USERNAME && env.SMTP_PASSWORD ? { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD } : undefined;

  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE && env.SMTP_PORT === SUBMISSION_PORT,
    auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/** SMTP si está configurado; si no (solo desarrollo, lo garantiza `loadEnv`), la consola */
export function createMailer(env: MailEnv): Mailer {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return new ConsoleMailer();
  return new SmtpMailer(smtpTransport({ ...env, SMTP_HOST: env.SMTP_HOST }), env.SMTP_FROM);
}
