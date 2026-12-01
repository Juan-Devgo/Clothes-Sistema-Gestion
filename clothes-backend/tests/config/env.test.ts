import { describe, expect, test } from 'bun:test';
import { loadEnv } from '@/config/env';
import { ConsoleMailer } from '@/infrastructure/mail/console-mailer';
import { createMailer } from '@/infrastructure/mail/create-mailer';
import { SmtpMailer } from '@/infrastructure/mail/smtp-mailer';

describe('loadEnv', () => {
  test('en desarrollo todo tiene valor por defecto', () => {
    expect(loadEnv({})).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      SESSION_TTL_HOURS: 168,
      SMTP_PORT: 465,
      SMTP_SECURE: true,
    });
  });

  test('en producción exige el correo del administrador y SMTP', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/ADMIN_EMAIL[\s\S]*SMTP_HOST[\s\S]*SMTP_FROM/);
  });

  test('en producción con correo configurado arranca', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      ADMIN_EMAIL: 'admin@example.com',
      SMTP_HOST: 'smtp.example.com',
      SMTP_FROM: 'Clothes <no-reply@example.com>',
      SMTP_SECURE: 'false',
      SMTP_PORT: '587',
    });
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.SMTP_PORT).toBe(587);
  });

  test('sin SMTP_SECURE solo usa TLS directo en el puerto 465', () => {
    expect(loadEnv({ SMTP_PORT: '587' }).SMTP_SECURE).toBe(false);
    expect(loadEnv({ SMTP_PORT: '465' }).SMTP_SECURE).toBe(true);
    expect(loadEnv({ SMTP_PORT: '2525', SMTP_SECURE: 'true' }).SMTP_SECURE).toBe(true);
  });

  test('sin SMTP_FROM el remitente es el usuario SMTP si es un correo', () => {
    const pass = { SMTP_PASSWORD: 'secreto' };
    expect(loadEnv({ ...pass, SMTP_USERNAME: 'no-reply@example.com' }).SMTP_FROM).toBe('no-reply@example.com');
    expect(loadEnv({ ...pass, SMTP_USERNAME: 'apikey' }).SMTP_FROM).toBeUndefined();
    expect(
      loadEnv({ ...pass, SMTP_USERNAME: 'user@example.com', SMTP_FROM: 'Clothes <no-reply@example.com>' }).SMTP_FROM,
    ).toBe('Clothes <no-reply@example.com>');
  });

  test('un correo de administrador inválido es un error', () => {
    expect(() => loadEnv({ ADMIN_EMAIL: 'no-es-correo' })).toThrow(/ADMIN_EMAIL/);
  });

  test('una variable vacía cuenta como no definida', () => {
    const env = loadEnv({ ADMIN_EMAIL: '', SMTP_HOST: '', SMTP_PORT: '', SMTP_USERNAME: '', SMTP_PASSWORD: '' });
    expect(env.ADMIN_EMAIL).toBeUndefined();
    expect(env.SMTP_HOST).toBeUndefined();
    expect(env.SMTP_PORT).toBe(465);
  });

  test('SMTP_FROM debe traer una dirección de correo', () => {
    for (const from of ['no-reply@example.com', 'Clothes <no-reply@example.com>', '"Clothes - Saldos" <no-reply@example.com>']) {
      expect(loadEnv({ SMTP_FROM: from }).SMTP_FROM).toBe(from);
    }
    for (const from of ['Sistema de Gestión - Clothes', 'Clothes <no-es-correo>', 'Clothes <>', 'Clothes no-reply@example.com']) {
      expect(() => loadEnv({ SMTP_FROM: from })).toThrow(/SMTP_FROM/);
    }
  });

  test('con SMTP_HOST se exige remitente también fuera de producción', () => {
    expect(() => loadEnv({ SMTP_HOST: 'smtp.example.com' })).toThrow(/SMTP_FROM/);
    expect(() => loadEnv({ SMTP_HOST: 'smtp.example.com', SMTP_USERNAME: 'apikey', SMTP_PASSWORD: 'x' })).toThrow(
      /SMTP_FROM/,
    );
  });

  test('SMTP_HOST es solo el nombre del servidor', () => {
    expect(loadEnv({ SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'a@example.com' }).SMTP_HOST).toBe('smtp.example.com');
    for (const host of ['smtp://smtp.example.com', 'smtp.example.com:587', 'smtp example.com']) {
      expect(() => loadEnv({ SMTP_HOST: host, SMTP_FROM: 'a@example.com' })).toThrow(/SMTP_HOST/);
    }
  });

  test('SMTP_PORT es un puerto válido', () => {
    for (const port of ['0', '65536', 'abc', '587.5']) {
      expect(() => loadEnv({ SMTP_PORT: port })).toThrow(/SMTP_PORT/);
    }
  });

  test('SMTP_USERNAME y SMTP_PASSWORD van juntas', () => {
    expect(() => loadEnv({ SMTP_USERNAME: 'user' })).toThrow(/SMTP_PASSWORD/);
    expect(() => loadEnv({ SMTP_PASSWORD: 'secreto' })).toThrow(/SMTP_USERNAME/);
  });

  test('SMTP_SECURE no puede contradecir el modo TLS de los puertos estándar', () => {
    expect(() => loadEnv({ SMTP_PORT: '465', SMTP_SECURE: 'false' })).toThrow(/SMTP_SECURE/);
    expect(() => loadEnv({ SMTP_PORT: '587', SMTP_SECURE: 'true' })).toThrow(/SMTP_SECURE/);
    expect(() => loadEnv({ SMTP_PORT: '25', SMTP_SECURE: 'true' })).toThrow(/SMTP_SECURE/);
    expect(() => loadEnv({ SMTP_SECURE: 'quizás' })).toThrow(/SMTP_SECURE/);
  });
});

describe('createMailer', () => {
  const base = { SMTP_PORT: 465, SMTP_SECURE: true };

  test('sin SMTP escribe en la consola', () => {
    expect(createMailer(base)).toBeInstanceOf(ConsoleMailer);
  });

  test('con SMTP usa nodemailer, con o sin usuario', () => {
    const smtp = { ...base, SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'no-reply@example.com' };
    expect(createMailer(smtp)).toBeInstanceOf(SmtpMailer);
    expect(createMailer({ ...smtp, SMTP_USERNAME: 'user', SMTP_PASSWORD: 'pass' })).toBeInstanceOf(SmtpMailer);
  });
});
