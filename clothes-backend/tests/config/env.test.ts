import { describe, expect, test } from 'bun:test';
import { loadEnv } from '@/config/env';
import { ConsoleMailer } from '@/infrastructure/mail/console-mailer';
import { createMailer, smtpTransport } from '@/infrastructure/mail/create-mailer';
import { SmtpMailer } from '@/infrastructure/mail/smtp-mailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';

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

function errorMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('No lanzó');
}

describe('loadEnv: persistencia y almacenamiento', () => {
  const ARN = {
    AURORA_RESOURCE_ARN: 'arn:aws:rds:us-east-1:123456789012:cluster:clothes',
    AURORA_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:clothes-db',
    AURORA_DATABASE: 'clothes',
  };

  test('por defecto SQLite en DATABASE_PATH y fotos en PHOTOS_DIR, como antes', () => {
    expect(loadEnv({})).toMatchObject({
      PERSISTENCE: 'sqlite',
      STORAGE: 'filesystem',
      persistence: { kind: 'sqlite', path: 'data/clothes.db' },
      storage: { kind: 'filesystem', dir: 'data/photos' },
    });
    const custom = loadEnv({ DATABASE_PATH: 'otra/base.db', PHOTOS_DIR: 'otra/fotos' });
    expect(custom.persistence).toEqual({ kind: 'sqlite', path: 'otra/base.db' });
    expect(custom.storage).toEqual({ kind: 'filesystem', dir: 'otra/fotos' });
  });

  test('las variables vacías de .env.example dejan los valores por defecto', () => {
    const env = loadEnv({ PERSISTENCE: '', POSTGRES_CLIENT: '', STORAGE: '', S3_BUCKET: '', S3_PREFIX: '', S3_ENDPOINT: '' });
    expect(env.persistence.kind).toBe('sqlite');
    expect(env.storage.kind).toBe('filesystem');
  });

  test('postgres por la Data API', () => {
    const env = loadEnv({ PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'data-api', AWS_REGION: 'us-east-1', ...ARN });
    expect(env.persistence).toEqual({
      kind: 'postgres',
      client: 'data-api',
      resourceArn: ARN.AURORA_RESOURCE_ARN,
      secretArn: ARN.AURORA_SECRET_ARN,
      database: 'clothes',
    });
  });

  test('postgres por URL', () => {
    for (const url of ['postgres://u:c@localhost:5432/clothes', 'postgresql://u:c@db.example.com/clothes']) {
      const env = loadEnv({ PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'url', POSTGRES_URL: url });
      expect(env.persistence).toEqual({ kind: 'postgres', client: 'url', url });
    }
  });

  test('S3 con región de AWS, prefijo opcional', () => {
    expect(loadEnv({ STORAGE: 's3', S3_BUCKET: 'fotos-clothes', AWS_REGION: 'us-east-1' }).storage).toEqual({
      kind: 's3',
      bucket: 'fotos-clothes',
      region: 'us-east-1',
    });
    expect(
      loadEnv({ STORAGE: 's3', S3_BUCKET: 'fotos-clothes', AWS_REGION: 'us-east-1', S3_PREFIX: 'prod/fotos' }).storage,
    ).toEqual({ kind: 's3', bucket: 'fotos-clothes', region: 'us-east-1', prefix: 'prod/fotos' });
  });

  test('S3 compatible con S3_ENDPOINT no exige región', () => {
    expect(loadEnv({ STORAGE: 's3', S3_BUCKET: 'fotos', S3_ENDPOINT: 'http://localhost:9000' }).storage).toEqual({
      kind: 's3',
      bucket: 'fotos',
      endpoint: 'http://localhost:9000',
    });
  });

  test('las dos selecciones se combinan', () => {
    const env = loadEnv({
      PERSISTENCE: 'postgres',
      POSTGRES_CLIENT: 'data-api',
      AWS_REGION: 'us-east-1',
      ...ARN,
      STORAGE: 's3',
      S3_BUCKET: 'fotos-clothes',
    });
    expect(env.persistence.kind).toBe('postgres');
    expect(env.storage).toEqual({ kind: 's3', bucket: 'fotos-clothes', region: 'us-east-1' });
  });

  test('un valor desconocido es un error', () => {
    expect(() => loadEnv({ PERSISTENCE: 'mysql' })).toThrow(/Debe ser sqlite o postgres[\s\S]*PERSISTENCE/);
    expect(() => loadEnv({ STORAGE: 'gcs' })).toThrow(/Debe ser filesystem o s3[\s\S]*STORAGE/);
    expect(() => loadEnv({ PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'pg' })).toThrow(
      /Debe ser data-api o url[\s\S]*POSTGRES_CLIENT/,
    );
  });

  test('postgres sin POSTGRES_CLIENT es un error', () => {
    expect(() => loadEnv({ PERSISTENCE: 'postgres' })).toThrow(/Requerida con PERSISTENCE=postgres[\s\S]*POSTGRES_CLIENT/);
  });

  test('la Data API exige cada una de sus variables', () => {
    const complete = { PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'data-api', AWS_REGION: 'us-east-1', ...ARN };
    for (const key of ['AURORA_RESOURCE_ARN', 'AURORA_SECRET_ARN', 'AURORA_DATABASE', 'AWS_REGION'] as const) {
      const { [key]: _omitted, ...rest } = complete;
      expect(() => loadEnv(rest)).toThrow(new RegExp(`Requerida con POSTGRES_CLIENT=data-api[\\s\\S]*${key}`));
    }
  });

  test('postgres por URL exige POSTGRES_URL', () => {
    expect(() => loadEnv({ PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'url' })).toThrow(
      /Requerida con POSTGRES_CLIENT=url[\s\S]*POSTGRES_URL/,
    );
  });

  test('S3 exige el bucket y, sin S3_ENDPOINT, la región', () => {
    expect(() => loadEnv({ STORAGE: 's3', AWS_REGION: 'us-east-1' })).toThrow(/Requerida con STORAGE=s3[\s\S]*S3_BUCKET/);
    expect(() => loadEnv({ STORAGE: 's3', S3_BUCKET: 'fotos' })).toThrow(
      /Requerida con STORAGE=s3 sin S3_ENDPOINT[\s\S]*AWS_REGION/,
    );
  });

  test('una variable que piden dos opciones se reporta una vez', () => {
    const message = errorMessage(() =>
      loadEnv({ PERSISTENCE: 'postgres', POSTGRES_CLIENT: 'data-api', ...ARN, STORAGE: 's3', S3_BUCKET: 'f' }),
    );
    expect(message.match(/AWS_REGION/g)).toHaveLength(1);
  });

  test('las variables de una opción no elegida no se exigen', () => {
    expect(loadEnv({ POSTGRES_CLIENT: 'url', S3_BUCKET: 'fotos' }).persistence.kind).toBe('sqlite');
  });

  test('ARN, URL y prefijo con formato inválido son errores', () => {
    expect(() => loadEnv({ AURORA_RESOURCE_ARN: 'clothes' })).toThrow(/ARN del clúster[\s\S]*AURORA_RESOURCE_ARN/);
    expect(() => loadEnv({ AURORA_SECRET_ARN: ARN.AURORA_RESOURCE_ARN })).toThrow(/ARN del secreto[\s\S]*AURORA_SECRET_ARN/);
    expect(() => loadEnv({ POSTGRES_URL: 'mysql://u:c@localhost/clothes' })).toThrow(/postgres:\/\/[\s\S]*POSTGRES_URL/);
    expect(() => loadEnv({ S3_ENDPOINT: 'localhost:9000' })).toThrow(/S3_ENDPOINT/);
    for (const prefix of ['../fuera', 'a/./b', 'fotos con espacio', '/']) {
      expect(() => loadEnv({ S3_PREFIX: prefix })).toThrow(/S3_PREFIX/);
    }
  });
});

describe('createMailer', () => {
  const base = { SMTP_PORT: 465, SMTP_SECURE: true };
  /** Opciones con las que quedó armado el transporte de nodemailer */
  const optionsOf = (env: Parameters<typeof smtpTransport>[0]) => smtpTransport(env).options as SMTPTransport.Options;

  test('sin SMTP escribe en la consola', () => {
    expect(createMailer(base)).toBeInstanceOf(ConsoleMailer);
  });

  test('con SMTP usa nodemailer, con o sin usuario', () => {
    const smtp = { ...base, SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'no-reply@example.com' };
    expect(createMailer(smtp)).toBeInstanceOf(SmtpMailer);
    expect(createMailer({ ...smtp, SMTP_USERNAME: 'user', SMTP_PASSWORD: 'pass' })).toBeInstanceOf(SmtpMailer);
  });

  test('SES por el puerto 587: STARTTLS obligatorio y credenciales SMTP', () => {
    const env = loadEnv({
      SMTP_HOST: 'email-smtp.us-east-1.amazonaws.com',
      SMTP_PORT: '587',
      SMTP_USERNAME: 'AKIAEXAMPLE',
      SMTP_PASSWORD: 'clave-smtp',
      SMTP_FROM: 'Clothes <no-reply@example.com>',
    });
    expect(optionsOf({ ...env, SMTP_HOST: env.SMTP_HOST ?? '' })).toMatchObject({
      host: 'email-smtp.us-east-1.amazonaws.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'AKIAEXAMPLE', pass: 'clave-smtp' },
    });
  });

  test('TLS directo no pide STARTTLS y los tiempos máximos caben en una invocación', () => {
    const options = optionsOf({ ...base, SMTP_HOST: 'smtp.example.com' });
    expect(options).toMatchObject({ secure: true, requireTLS: false, auth: undefined });
    expect(options.connectionTimeout).toBeLessThanOrEqual(10_000);
    expect(options.socketTimeout).toBeLessThanOrEqual(20_000);
    expect(optionsOf({ SMTP_PORT: 2525, SMTP_SECURE: false, SMTP_HOST: 'localhost' }).requireTLS).toBe(false);
  });
});

describe('loadEnv: Lambda y CloudFront', () => {
  const SECRET = 'x'.repeat(32);

  test('por defecto migra al arrancar y no verifica el origen', () => {
    const env = loadEnv({});
    expect(env.RUN_MIGRATIONS_ON_START).toBe(true);
    expect(env.ORIGIN_VERIFY_HEADER).toBe('x-origin-verify');
    expect(env.originVerify).toBeUndefined();
  });

  test('RUN_MIGRATIONS_ON_START acepta false', () => {
    expect(loadEnv({ RUN_MIGRATIONS_ON_START: 'false' }).RUN_MIGRATIONS_ON_START).toBe(false);
    expect(() => loadEnv({ RUN_MIGRATIONS_ON_START: 'tal vez' })).toThrow(/RUN_MIGRATIONS_ON_START/);
  });

  test('con secreto arma la verificación, con la cabecera en minúsculas', () => {
    const env = loadEnv({ ORIGIN_VERIFY_HEADER: 'X-Clothes-Origin', ORIGIN_VERIFY_SECRET: SECRET });
    expect(env.originVerify).toEqual({ header: 'x-clothes-origin', secret: SECRET });
  });

  test('en Lambda el secreto es obligatorio', () => {
    expect(() => loadEnv({ AWS_LAMBDA_FUNCTION_NAME: 'clothes-api' })).toThrow(/Requerida en Lambda[\s\S]*ORIGIN_VERIFY_SECRET/);
    expect(loadEnv({ AWS_LAMBDA_FUNCTION_NAME: 'clothes-api', ORIGIN_VERIFY_SECRET: SECRET }).originVerify).toBeDefined();
  });

  test('un secreto corto o una cabecera inválida son errores', () => {
    expect(() => loadEnv({ ORIGIN_VERIFY_SECRET: 'corto' })).toThrow(/al menos 32[\s\S]*ORIGIN_VERIFY_SECRET/);
    expect(() => loadEnv({ ORIGIN_VERIFY_HEADER: 'x origin: verify' })).toThrow(/ORIGIN_VERIFY_HEADER/);
  });
});
