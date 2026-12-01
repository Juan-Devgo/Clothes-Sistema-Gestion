import { describe, expect, test } from 'bun:test';
import nodemailer from 'nodemailer';
import { ConsoleMailer } from '@/infrastructure/mail/console-mailer';
import { SmtpMailer } from '@/infrastructure/mail/smtp-mailer';
import { BunPasswordHasher } from '@/infrastructure/security/bun-password-hasher';
import { CryptoSecrets } from '@/infrastructure/security/crypto-secrets';
import { InMemoryRateLimiter } from '@/infrastructure/security/in-memory-rate-limiter';
import { FixedClock } from '../support/fakes';

describe('BunPasswordHasher', () => {
  const hasher = new BunPasswordHasher();

  test('hashea con argon2id y verifica', async () => {
    const hash = await hasher.hash('secreta-123');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await hasher.verify('secreta-123', hash)).toBe(true);
    expect(await hasher.verify('otra-clave', hash)).toBe(false);
    expect(hasher.needsRehash(hash)).toBe(false);
  });

  test('verifica hashes bcrypt de Strapi y pide migrarlos', async () => {
    const bcrypt = await Bun.password.hash('secreta-123', { algorithm: 'bcrypt', cost: 4 });

    expect(await hasher.verify('secreta-123', bcrypt)).toBe(true);
    expect(hasher.needsRehash(bcrypt)).toBe(true);
  });

  test('un hash corrupto no verifica ni lanza', async () => {
    expect(await hasher.verify('secreta-123', 'no-es-un-hash')).toBe(false);
  });
});

describe('CryptoSecrets', () => {
  const secrets = new CryptoSecrets();

  test('tokens de sesión largos y distintos', () => {
    const a = secrets.sessionToken();
    const b = secrets.sessionToken();

    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test('códigos de 4 dígitos', () => {
    for (let i = 0; i < 50; i++) expect(secrets.verificationCode()).toMatch(/^\d{4}$/);
  });

  test('digest es estable y matches compara', () => {
    const digest = secrets.digest('1234');

    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(secrets.digest('1234')).toBe(digest);
    expect(secrets.matches('1234', digest)).toBe(true);
    expect(secrets.matches('1235', digest)).toBe(false);
    expect(secrets.matches('1234', 'corto')).toBe(false);
  });
});

describe('InMemoryRateLimiter', () => {
  test('permite hasta el límite dentro de la ventana y se reinicia al vencer', () => {
    const clock = new FixedClock();
    const limiter = new InMemoryRateLimiter({ limit: 2, windowMs: 1000, clock });

    expect(limiter.consume('a')).toBe(true);
    expect(limiter.consume('a')).toBe(true);
    expect(limiter.consume('a')).toBe(false);
    expect(limiter.consume('b')).toBe(true);

    clock.advance(1000);
    expect(limiter.consume('a')).toBe(true);
  });

  test('con muchas claves limpia las ventanas vencidas', () => {
    const clock = new FixedClock();
    const limiter = new InMemoryRateLimiter({ limit: 1, windowMs: 1000, clock });
    for (let i = 0; i < 1000; i++) limiter.consume(`k-${i}`);

    clock.advance(1000);
    expect(limiter.consume('nueva')).toBe(true);
    // `k-0` se limpió: vuelve a empezar su ventana
    expect(limiter.consume('k-0')).toBe(true);
    expect(limiter.consume('k-0')).toBe(false);
  });

  test('reset libera la clave', () => {
    const limiter = new InMemoryRateLimiter({ limit: 1, windowMs: 1000, clock: new FixedClock() });

    limiter.consume('a');
    expect(limiter.consume('a')).toBe(false);
    limiter.reset('a');
    expect(limiter.consume('a')).toBe(true);
  });
});

describe('mailers', () => {
  const message = { to: 'ana@example.com', subject: 'Asunto', text: 'Hola', html: '<p>Hola</p>' };

  test('SmtpMailer arma el correo con el remitente configurado', async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true });
    const sent: string[] = [];
    const original = transport.sendMail.bind(transport);
    transport.sendMail = (async (mail: nodemailer.SendMailOptions) => {
      const info = await original(mail);
      sent.push(String(info.message));
      return info;
    }) as typeof transport.sendMail;

    await new SmtpMailer(transport, 'Clothes <no-reply@example.com>').send(message);

    const parsed = JSON.parse(sent[0]!) as { from: { address: string }; to: { address: string }[]; subject: string };
    expect(parsed.from.address).toBe('no-reply@example.com');
    expect(parsed.to[0]?.address).toBe('ana@example.com');
    expect(parsed.subject).toBe('Asunto');
  });

  test('ConsoleMailer escribe el correo en la salida', async () => {
    const lines: string[] = [];
    await new ConsoleMailer((line) => lines.push(line)).send(message);

    expect(lines.join('\n')).toContain('ana@example.com');
    expect(lines.join('\n')).toContain('Hola');
  });
});
