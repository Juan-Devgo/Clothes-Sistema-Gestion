import * as z from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Origen del backend (`clothes-backend`) */
  API_URL: z.url().default('http://localhost:3001'),
});

export type Env = z.infer<typeof schema>;

/** Variables de entorno validadas. Bun ya carga `.env` solo. */
export function loadEnv(source: Record<string, string | undefined> = Bun.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
