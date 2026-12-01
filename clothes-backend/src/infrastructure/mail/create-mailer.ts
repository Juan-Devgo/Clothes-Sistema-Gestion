import nodemailer from 'nodemailer';
import type { Env } from '@/config/env';
import type { Mailer } from '@/domain/shared/ports';
import { ConsoleMailer } from './console-mailer';
import { SmtpMailer } from './smtp-mailer';

type MailEnv = Pick<Env, 'SMTP_PORT' | 'SMTP_SECURE'> &
  Partial<Pick<Env, 'SMTP_HOST' | 'SMTP_USERNAME' | 'SMTP_PASSWORD' | 'SMTP_FROM'>>;

/** SMTP si está configurado; si no (solo desarrollo, lo garantiza `loadEnv`), la consola */
export function createMailer(env: MailEnv): Mailer {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return new ConsoleMailer();

  const auth =
    env.SMTP_USERNAME && env.SMTP_PASSWORD ? { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD } : undefined;

  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth,
  });
  return new SmtpMailer(transport, env.SMTP_FROM);
}
