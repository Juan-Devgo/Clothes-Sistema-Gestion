import * as z from 'zod';
import { isValidKeyPrefix } from '@/infrastructure/storage/photo-key';

/** En producción no se arranca sin correo real: los códigos de registro irían a la consola */
const REQUIRED_IN_PRODUCTION = ['ADMIN_EMAIL', 'SMTP_HOST', 'SMTP_FROM'] as const;

/** Puertos con modo TLS fijo: 465 es TLS directo; 25 y 587 son STARTTLS */
const STANDARD_PORT_SECURE: Record<number, boolean> = { 25: false, 465: true, 587: false };

/** `correo` o `Nombre <correo>`; el nombre puede ir entre comillas */
const SENDER = /^(?:[^<>]*<([^<>]*)>|([^<>]+))$/;

/** Un remitente sin dirección (solo el nombre) lo rechaza el servidor SMTP al enviar */
function hasSenderAddress(from: string): boolean {
  const match = SENDER.exec(from.trim());
  const address = (match?.[1] ?? match?.[2])?.trim();
  return z.email().safeParse(address).success;
}

/** Dónde viven los datos: SQLite en un archivo o Postgres (Aurora por la Data API, o una URL) */
export type PersistenceConfig =
  | { kind: 'sqlite'; path: string }
  | { kind: 'postgres'; client: 'data-api'; resourceArn: string; secretArn: string; database: string }
  | { kind: 'postgres'; client: 'url'; url: string };

/** Dónde viven las fotos: una carpeta local o un bucket de S3 (o compatible) */
export type StorageConfig =
  | { kind: 'filesystem'; dir: string }
  | { kind: 's3'; bucket: string; prefix?: string; region?: string; endpoint?: string };

/** Las variables de la selección de persistencia y almacenamiento, ya validadas una por una */
interface SelectionVars {
  DATABASE_PATH: string;
  PHOTOS_DIR: string;
  PERSISTENCE: 'sqlite' | 'postgres';
  POSTGRES_CLIENT?: 'data-api' | 'url';
  AURORA_RESOURCE_ARN?: string;
  AURORA_SECRET_ARN?: string;
  AURORA_DATABASE?: string;
  POSTGRES_URL?: string;
  STORAGE: 'filesystem' | 's3';
  S3_BUCKET?: string;
  S3_PREFIX?: string;
  S3_ENDPOINT?: string;
  AWS_REGION?: string;
}

type SelectionKey = Exclude<keyof SelectionVars, 'PERSISTENCE' | 'STORAGE'>;

/** Lo que exige cada opción elegida, con la opción que lo pide (para el mensaje) */
function requirementsOf(env: SelectionVars): { when: string; keys: SelectionKey[] }[] {
  const requirements: { when: string; keys: SelectionKey[] }[] = [];
  if (env.PERSISTENCE === 'postgres') {
    requirements.push({ when: 'PERSISTENCE=postgres', keys: ['POSTGRES_CLIENT'] });
    if (env.POSTGRES_CLIENT === 'data-api') {
      requirements.push({
        when: 'POSTGRES_CLIENT=data-api',
        keys: ['AURORA_RESOURCE_ARN', 'AURORA_SECRET_ARN', 'AURORA_DATABASE', 'AWS_REGION'],
      });
    }
    if (env.POSTGRES_CLIENT === 'url') requirements.push({ when: 'POSTGRES_CLIENT=url', keys: ['POSTGRES_URL'] });
  }
  if (env.STORAGE === 's3') {
    requirements.push({ when: 'STORAGE=s3', keys: ['S3_BUCKET'] });
    // Con S3_ENDPOINT (MinIO, R2…) la región la pone el servicio
    if (!env.S3_ENDPOINT) requirements.push({ when: 'STORAGE=s3 sin S3_ENDPOINT', keys: ['AWS_REGION'] });
  }
  return requirements;
}

/** Un error por variable que falte (una sola vez aunque la pidan dos opciones) */
function checkSelection(env: SelectionVars, ctx: z.RefinementCtx): void {
  const missing = new Map<SelectionKey, string>();
  for (const { when, keys } of requirementsOf(env)) {
    for (const key of keys) if (!env[key] && !missing.has(key)) missing.set(key, when);
  }
  for (const [key, when] of missing) ctx.addIssue({ code: 'custom', path: [key], message: `Requerida con ${when}` });
}

/** Una variable que `checkSelection` ya exigió */
function given(value: string | undefined): string {
  if (value === undefined) throw new Error('Variable requerida sin validar');
  return value;
}

function persistenceConfig(env: SelectionVars): PersistenceConfig {
  if (env.PERSISTENCE === 'sqlite') return { kind: 'sqlite', path: env.DATABASE_PATH };
  if (env.POSTGRES_CLIENT === 'url') return { kind: 'postgres', client: 'url', url: given(env.POSTGRES_URL) };
  return {
    kind: 'postgres',
    client: 'data-api',
    resourceArn: given(env.AURORA_RESOURCE_ARN),
    secretArn: given(env.AURORA_SECRET_ARN),
    database: given(env.AURORA_DATABASE),
  };
}

function storageConfig(env: SelectionVars): StorageConfig {
  if (env.STORAGE === 'filesystem') return { kind: 'filesystem', dir: env.PHOTOS_DIR };
  return {
    kind: 's3',
    bucket: given(env.S3_BUCKET),
    ...(env.S3_PREFIX && { prefix: env.S3_PREFIX }),
    ...(env.AWS_REGION && { region: env.AWS_REGION }),
    ...(env.S3_ENDPOINT && { endpoint: env.S3_ENDPOINT }),
  };
}

/** ARN de un recurso de AWS del servicio dado (`arn:aws:rds:…`, `arn:aws-us-gov:secretsmanager:…`) */
const arnOf = (service: string) => new RegExp(String.raw`^arn:aws[\w-]*:${service}:`);

/** Nombre de cabecera HTTP: letras, números y guiones */
const HEADER_NAME = /^[A-Za-z0-9-]+$/;

/** Un secreto más corto se adivina; `openssl rand -hex 32` da 64 caracteres */
const MIN_ORIGIN_SECRET_LENGTH = 32;

/** `VAR=` vacía (como en `.env.example`) cuenta como no definida */
function dropEmpty(source: unknown): unknown {
  if (typeof source !== 'object' || source === null) return source;
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
}

const schema = z.preprocess(
  dropEmpty,
  z
    .object({
      NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
      PORT: z.coerce.number().int().min(1).max(65535).default(3001),
      DATABASE_PATH: z.string().min(1).default('data/clothes.db'),
      /** Carpeta de las fotos de productos */
      PHOTOS_DIR: z.string().min(1).default('data/photos'),
      PERSISTENCE: z.enum(['sqlite', 'postgres'], 'Debe ser sqlite o postgres').default('sqlite'),
      /** Con `PERSISTENCE=postgres`: `data-api` (Aurora, Lambda) o `url` (un servidor con URL) */
      POSTGRES_CLIENT: z.enum(['data-api', 'url'], 'Debe ser data-api o url').optional(),
      AURORA_RESOURCE_ARN: z
        .string()
        .regex(arnOf('rds'), 'Debe ser el ARN del clúster (arn:aws:rds:región:cuenta:cluster:nombre)')
        .optional(),
      AURORA_SECRET_ARN: z
        .string()
        .regex(arnOf('secretsmanager'), 'Debe ser el ARN del secreto (arn:aws:secretsmanager:región:cuenta:secret:nombre)')
        .optional(),
      AURORA_DATABASE: z.string().min(1).optional(),
      POSTGRES_URL: z
        .url({ protocol: /^postgres(?:ql)?$/, error: 'Debe ser una URL postgres://usuario:clave@host:5432/base' })
        .optional(),
      STORAGE: z.enum(['filesystem', 's3'], 'Debe ser filesystem o s3').default('filesystem'),
      S3_BUCKET: z.string().min(1).optional(),
      /** Carpeta dentro del bucket */
      S3_PREFIX: z
        .string()
        .refine(isValidKeyPrefix, 'Solo tramos con letras, números, -, _ o . separados por / (sin . ni ..)')
        .optional(),
      /** Servicio compatible con S3 (MinIO, R2…); sin definir, el de AWS de la región */
      S3_ENDPOINT: z.url({ protocol: /^https?$/, error: 'Debe ser una URL http(s)://host[:puerto]' }).optional(),
      /** Región de AWS (Data API y S3). En Lambda ya viene puesta. */
      AWS_REGION: z.string().min(1).optional(),
      /** Lambda la define siempre: ahí se exige el secreto de origen */
      AWS_LAMBDA_FUNCTION_NAME: z.string().min(1).optional(),
      /** Aplicar las migraciones al arrancar. En Lambda, false: se migran aparte (`db:migrate` o la acción `migrate`) */
      RUN_MIGRATIONS_ON_START: z.stringbool({ error: 'Debe ser true o false' }).default(true),
      /** Cabecera con la que CloudFront demuestra que la petición pasó por él */
      ORIGIN_VERIFY_HEADER: z
        .string()
        .regex(HEADER_NAME, 'Debe ser un nombre de cabecera (letras, números y guiones)')
        .transform((name) => name.toLowerCase())
        .default('x-origin-verify'),
      /** Valor secreto de esa cabecera; sin definir no se verifica (desarrollo local) */
      ORIGIN_VERIFY_SECRET: z
        .string()
        .min(MIN_ORIGIN_SECRET_LENGTH, `Debe tener al menos ${MIN_ORIGIN_SECRET_LENGTH} caracteres`)
        .optional(),
      SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
      /** Recibe los códigos que aprueban un registro */
      ADMIN_EMAIL: z.email('Debe ser un correo válido').optional(),
      SMTP_HOST: z
        .hostname('Debe ser solo el nombre del servidor, sin protocolo ni puerto (smtp.example.com)')
        .optional(),
      SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
      /** TLS directo. Sin definir: solo en el puerto 465; en los demás (587) se usa STARTTLS */
      SMTP_SECURE: z.stringbool({ error: 'Debe ser true o false' }).optional(),
      SMTP_USERNAME: z.string().min(1).optional(),
      SMTP_PASSWORD: z.string().min(1).optional(),
      /** Remitente: `Clothes <no-reply@dominio>`. Sin definir: `SMTP_USERNAME` si es un correo */
      SMTP_FROM: z
        .string()
        .refine(hasSenderAddress, 'Debe ser "correo" o "Nombre <correo>" con un correo válido')
        .optional(),
    })
    .superRefine((env, ctx) => {
      // Con solo una de las dos, nodemailer se conecta sin autenticar y el servidor rechaza el envío
      if (env.SMTP_USERNAME && !env.SMTP_PASSWORD) {
        ctx.addIssue({ code: 'custom', path: ['SMTP_PASSWORD'], message: 'Requerida con SMTP_USERNAME' });
      }
      if (env.SMTP_PASSWORD && !env.SMTP_USERNAME) {
        ctx.addIssue({ code: 'custom', path: ['SMTP_USERNAME'], message: 'Requerida con SMTP_PASSWORD' });
      }
      // La URL de la función es pública: sin el secreto se llegaría a la API sin pasar por CloudFront
      if (env.AWS_LAMBDA_FUNCTION_NAME && !env.ORIGIN_VERIFY_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['ORIGIN_VERIFY_SECRET'],
          message: 'Requerida en Lambda (la envía CloudFront en ORIGIN_VERIFY_HEADER)',
        });
      }
      // Un modo TLS equivocado no falla al arrancar: el envío se cuelga o da error de versión TLS
      const secure = STANDARD_PORT_SECURE[env.SMTP_PORT];
      if (env.SMTP_SECURE !== undefined && secure !== undefined && env.SMTP_SECURE !== secure) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_SECURE'],
          message: `El puerto ${env.SMTP_PORT} usa ${secure ? 'TLS directo: debe ser true' : 'STARTTLS: debe ser false'}`,
        });
      }
    })
    // Lo que falta para la opción elegida se reporta al arrancar, no en la primera consulta
    .superRefine(checkSelection)
    .transform((env) => ({
      ...env,
      SMTP_SECURE: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
      SMTP_FROM: env.SMTP_FROM ?? z.email().safeParse(env.SMTP_USERNAME).data,
      /** Motor y cliente de la base, armado desde PERSISTENCE y sus variables */
      persistence: persistenceConfig(env),
      /** Almacén de las fotos, armado desde STORAGE y sus variables */
      storage: storageConfig(env),
      /** Cabecera secreta de CloudFront; sin secreto, no se verifica */
      originVerify: env.ORIGIN_VERIFY_SECRET
        ? { header: env.ORIGIN_VERIFY_HEADER, secret: env.ORIGIN_VERIFY_SECRET }
        : undefined,
    }))
    .superRefine((env, ctx) => {
      // Sin remitente `createMailer` caería a la consola aunque haya servidor SMTP
      const fromMissingWithHost = Boolean(env.SMTP_HOST) && !env.SMTP_FROM;
      if (fromMissingWithHost) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_FROM'],
          message: 'Requerida con SMTP_HOST (salvo que SMTP_USERNAME sea un correo)',
        });
      }
      if (env.NODE_ENV !== 'production') return;
      for (const key of REQUIRED_IN_PRODUCTION) {
        if (key === 'SMTP_FROM' && fromMissingWithHost) continue;
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Requerida en producción' });
      }
    }),
);

export type Env = z.infer<typeof schema>;

/** Variables de entorno validadas. Bun ya carga `.env` solo. */
export function loadEnv(source: Record<string, string | undefined> = Bun.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
