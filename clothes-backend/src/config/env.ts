import * as z from 'zod';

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
    .transform((env) => ({
      ...env,
      SMTP_SECURE: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
      SMTP_FROM: env.SMTP_FROM ?? z.email().safeParse(env.SMTP_USERNAME).data,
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
