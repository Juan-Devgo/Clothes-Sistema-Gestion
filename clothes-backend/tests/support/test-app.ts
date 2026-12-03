import { afterEach, beforeEach } from 'bun:test';
import type { Hono } from 'hono';
import { createApp, type AppOptions } from '@/api/app';
import { buildContainer } from '@/container';
import type { Persistence } from '@/infrastructure/persistence/shared/persistence';
import { createSqlitePersistence } from '@/infrastructure/persistence/sqlite/create-sqlite-persistence';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { FakeMailer, FakePasswordHasher, FakeRateLimiter } from './auth-fakes';
import { MemoryPhotoStorage } from './memory-photo-storage';
import { SQLITE_ENGINE, type TestEngine } from './engines';
import { FixedClock, SequentialIds } from './fakes';

export interface TestApp {
  app: Hono;
  mailer: FakeMailer;
  clock: FixedClock;
}

/** Contenedor completo sobre una persistencia ya migrada, con dobles para correo, hash, límites y fotos */
function containerOn(persistence: Persistence, clock: FixedClock, idPrefix: string) {
  const mailer = new FakeMailer();
  const photos = new MemoryPhotoStorage();
  const container = buildContainer({
    persistence,
    clock,
    photos,
    ids: new SequentialIds(idPrefix),
    auth: { hasher: new FakePasswordHasher(), mailer, limiter: new FakeRateLimiter(5) },
    config: { adminEmail: 'admin@example.com', sessionTtlMs: 24 * 60 * 60_000 },
  });
  return { mailer, clock, photos, container };
}

/**
 * Contenedor completo sobre una base de prueba nueva del motor (SQLite en
 * memoria por defecto). `db` sirve para sembrar o mirar con SQL y para cerrarla.
 */
export async function createTestContainer({ idPrefix = 'id', engine = SQLITE_ENGINE }: { idPrefix?: string; engine?: TestEngine } = {}) {
  const clock = new FixedClock();
  const db = await engine.open({ clock });
  return { db, ...containerOn(db.persistence, clock, idPrefix) };
}

export type TestContainer = Awaited<ReturnType<typeof createTestContainer>>;

/**
 * Contenedor nuevo del motor para cada test (se cierra al terminar). Devuelve
 * cómo leerlo dentro de los tests.
 */
export function useTestContainer(engine: TestEngine, { idPrefix = 'id' }: { idPrefix?: string } = {}): () => TestContainer {
  let current: TestContainer | undefined;
  beforeEach(async () => {
    current = await createTestContainer({ idPrefix, engine });
  });
  afterEach(async () => {
    await current?.db.close();
    current = undefined;
  });
  return () => {
    if (!current) throw new Error('El contenedor de prueba no está abierto');
    return current;
  };
}

/** Lo mismo sobre SQLite en memoria, sin esperar: para la app de los tests de API */
function createSqliteTestContainer(idPrefix: string) {
  const db = openDatabase(':memory:');
  migrate(db);
  const clock = new FixedClock();
  return containerOn(createSqlitePersistence({ db, clock }), clock, idPrefix);
}

export function createTestApp({ idPrefix = 'id', ...options }: { idPrefix?: string } & AppOptions = {}): TestApp {
  const { container, mailer, clock } = createSqliteTestContainer(idPrefix);
  return { app: createApp(container, options), mailer, clock };
}

export const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** Código de 4 dígitos del último correo enviado */
export function lastCode(mailer: FakeMailer): string {
  const text = mailer.sent.at(-1)?.text ?? '';
  const match = /Código: (\d{4})/.exec(text);
  if (!match?.[1]) throw new Error('el último correo no trae código');
  return match[1];
}

/** `clothes_session=…` de la respuesta, listo para la cabecera `Cookie` */
export function sessionCookie(response: Response): string {
  const header = response.headers.getSetCookie().find((cookie) => cookie.startsWith('clothes_session='));
  if (!header) throw new Error('la respuesta no abrió sesión');
  return header.split(';')[0]!;
}

export const credentials = {
  username: 'Vendedora Uno',
  email: 'ana@example.com',
  password: 'secreta-123',
  passwordConfirm: 'secreta-123',
};

/** Registra (con el código del administrador) e inicia sesión. Devuelve la cookie. */
export async function signIn({ app, mailer }: TestApp, user = credentials): Promise<string> {
  await app.request('/api/auth/register', json('POST', user));
  await app.request('/api/auth/register/verify', json('POST', { email: user.email, code: lastCode(mailer) }));
  const login = await app.request('/api/auth/login', json('POST', { email: user.email, password: user.password }));
  return sessionCookie(login);
}

export type Requester = (path: string, init?: RequestInit) => Promise<Response>;

/** App de prueba con una sesión ya abierta: cada petición lleva la cookie */
export async function signedInRequester(idPrefix = 'id'): Promise<Requester> {
  const ctx = createTestApp({ idPrefix });
  const cookie = await signIn(ctx);
  return (path, init = {}) =>
    Promise.resolve(ctx.app.request(path, { ...init, headers: { ...init.headers, Cookie: cookie } }));
}

/** `data` de una respuesta JSON */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- los tests comparan la forma con expect
export async function dataOf<T = any>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}
