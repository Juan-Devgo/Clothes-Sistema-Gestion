/**
 * `bun run smoke:lambda [-- --binary=dist/lambda/x64/bootstrap] [--docker=<imagen>]`: prueba de humo
 * del ejecutable de Lambda sin AWS. Lo arranca contra una Runtime API falsa
 * con SQLite y fotos en una carpeta temporal, y le manda eventos con la forma
 * de la URL de la función: migración, /health, sesión con cookies, consulta,
 * JSON en base64 y una foto (binaria) de ida y vuelta. Luego comprueba que un
 * error de arranque se reporte. Termina con código 1 si algo falla.
 *
 * Con `--docker=public.ecr.aws/amazonlinux/amazonlinux:2023-minimal` el
 * ejecutable corre dentro de Amazon Linux 2023 (el sistema de
 * `provided.al2023`), con la arquitectura del binario: un arm64 corre en una
 * máquina x86 por emulación (qemu + binfmt).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { arch, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { FakeLambdaRuntime } from '../tests/support/fake-lambda-runtime';
import {
  cookiePairs,
  functionUrlEvent,
  type FunctionUrlRequest,
  type FunctionUrlResult,
} from '../tests/support/function-url-event';
import { PNG } from '../tests/support/memory-photo-storage';

const HOST_ARCH = arch() === 'arm64' ? 'arm64' : 'x64';
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    binary: { type: 'string', default: join(import.meta.dir, '..', 'dist/lambda', HOST_ARCH, 'bootstrap') },
    docker: { type: 'string' },
  },
});
const binary = resolve(values.binary);
const image = values.docker;

/** Si una invocación no vuelve en este tiempo, el ejecutable se colgó */
const INVOCATION_TIMEOUT_MS = 60_000;

/** Plataforma de Docker según la máquina del ELF (byte 18: 0xB7 aarch64, 0x3E x86-64) */
async function dockerPlatform(): Promise<string> {
  const header = new Uint8Array(await Bun.file(binary).slice(0, 20).arrayBuffer());
  return header[18] === 0xb7 ? 'linux/arm64' : 'linux/amd64';
}

const SECRET = crypto.randomUUID() + crypto.randomUUID();
const ORIGIN = { 'x-origin-verify': SECRET };
const USER = { username: 'Prueba de humo', email: 'humo@example.com', password: 'secreta-123', passwordConfirm: 'secreta-123' };

let failures = 0;
function check(label: string, ok: boolean, detail: unknown = ''): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok   ' : 'FALLA'} ${label}${ok ? '' : ` → ${JSON.stringify(detail)}`}`);
}

/** El comando que arranca el ejecutable: directo o dentro de un contenedor */
async function command(env: Record<string, string>, dir: string): Promise<string[]> {
  if (!image) return [binary];
  return [
    'docker',
    'run',
    '--rm',
    '--init',
    '--network=host',
    // Los archivos de la carpeta temporal quedan del usuario actual (si no, de root)
    `--user=${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
    `--platform=${await dockerPlatform()}`,
    `--volume=${dirname(binary)}:/var/task:ro`,
    `--volume=${dir}:${dir}`,
    ...Object.entries(env).map(([name, value]) => `--env=${name}=${value}`),
    image,
    '/var/task/bootstrap',
  ];
}

/** Arranca el ejecutable como lo haría Lambda: solo con las variables de la función */
async function start(fake: FakeLambdaRuntime, dir: string, variables: Record<string, string>) {
  let output = '';
  const env = { AWS_LAMBDA_RUNTIME_API: fake.api, AWS_LAMBDA_FUNCTION_NAME: 'clothes-smoke', ...variables };
  const child = Bun.spawn(await command(env, dir), {
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...(image ? {} : env) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const decoder = new TextDecoder();
  const collect = async (stream: ReadableStream<Uint8Array>) => {
    for await (const chunk of stream) output += decoder.decode(chunk);
  };
  void collect(child.stdout);
  void collect(child.stderr);
  /** Encola el evento y espera su resultado, salvo que el ejecutable termine o se cuelgue */
  const invoke = (event: unknown) =>
    Promise.race([
      fake.invoke(event),
      child.exited.then((code) => Promise.reject(new Error(`El ejecutable terminó (código ${code}):\n${output}`))),
      Bun.sleep(INVOCATION_TIMEOUT_MS).then(() => Promise.reject(new Error(`Sin respuesta en ${INVOCATION_TIMEOUT_MS} ms:\n${output}`))),
    ]);
  return { child, invoke, output: () => output };
}

async function happyPath(dir: string): Promise<void> {
  const fake = new FakeLambdaRuntime();
  const startedAt = performance.now();
  const { child, invoke, output } = await start(fake, dir, {
    PERSISTENCE: 'sqlite',
    DATABASE_PATH: join(dir, 'clothes.db'),
    STORAGE: 'filesystem',
    PHOTOS_DIR: join(dir, 'photos'),
    RUN_MIGRATIONS_ON_START: 'false',
    ORIGIN_VERIFY_SECRET: SECRET,
  });

  try {
    const migrated = await invoke({ action: 'migrate' });
    const firstMs = Math.round(performance.now() - startedAt);
    check('acción migrate', migrated.kind === 'response' && JSON.stringify(migrated.body).includes('0001_init.sql'), migrated);
    console.log(`     arranque en frío + migración: ${firstMs} ms`);

    const send = async (request: FunctionUrlRequest): Promise<FunctionUrlResult> => {
      const outcome = await invoke(functionUrlEvent(request));
      if (outcome.kind !== 'response') throw new Error(`La invocación falló: ${JSON.stringify(outcome)}`);
      return outcome.body as FunctionUrlResult;
    };
    const sendJson = (method: string, path: string, body: unknown, extra: Partial<FunctionUrlRequest> = {}) =>
      send({ method, path, headers: { ...ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body), ...extra });

    const health = await send({ path: '/health', headers: ORIGIN });
    check('GET /health con la cabecera de CloudFront: 200', health.statusCode === 200 && health.body === '{"status":"ok"}', health);
    const direct = await send({ path: '/health' });
    check('GET /health sin la cabecera: 403', direct.statusCode === 403, direct);

    const registered = await sendJson('POST', '/api/auth/register', USER);
    const code = /Código: (\d{4})/.exec(output())?.[1];
    check('registro (argon2id) y código en el correo de consola', registered.statusCode === 202 && code !== undefined, registered);
    const verified = await sendJson('POST', '/api/auth/register/verify', { email: USER.email, code });
    check('aprobación del registro', verified.statusCode === 201, verified);

    const login = await sendJson('POST', '/api/auth/login', { email: USER.email, password: USER.password });
    const cookies = cookiePairs(login);
    check(
      'login: Set-Cookie en `cookies`, Secure y HttpOnly',
      login.statusCode === 200 && /^clothes_session=.*HttpOnly.*Secure/.test(login.cookies?.[0] ?? ''),
      login,
    );
    const me = await send({ path: '/api/auth/me', headers: ORIGIN, cookies });
    check('GET /api/auth/me con la cookie de vuelta: 200', me.statusCode === 200 && me.body.includes(USER.email), me);

    const supplier = await sendJson('POST', '/api/suppliers', { name: 'Botones Ltda', offeredProducts: 'Botones' }, { cookies, base64: true });
    check('POST JSON en base64: 201', supplier.statusCode === 201, supplier);
    const page = await send({ path: '/api/suppliers', query: 'search=Botones&pageSize=5', headers: ORIGIN, cookies });
    check('consulta con cadena de búsqueda', page.statusCode === 200 && /"total":1.*"pageSize":5|"pageSize":5.*"total":1/.test(page.body), page);

    const product = await sendJson('POST', '/api/products', { name: 'Blusa', priceMinor: 5_000_000 }, { cookies });
    const id = (JSON.parse(product.body) as { data: { id: string } }).data.id;
    const path = `/api/products/${id}/photo`;
    const uploaded = await send({ method: 'PUT', path, headers: { ...ORIGIN, 'content-type': 'image/png' }, cookies, body: PNG });
    check('PUT foto binaria (base64 en el evento)', uploaded.statusCode === 200, uploaded);
    const served = await send({ path, headers: ORIGIN, cookies });
    const bytes = new Uint8Array(Buffer.from(served.body, 'base64'));
    check(
      'GET foto: isBase64Encoded y mismos bytes',
      served.isBase64Encoded && Buffer.from(bytes).equals(Buffer.from(PNG)),
      { ...served, body: served.body.slice(0, 40) },
    );
  } finally {
    child.kill();
    await child.exited;
    await fake.stop();
  }
}

async function initError(dir: string): Promise<void> {
  const fake = new FakeLambdaRuntime();
  // En Lambda sin ORIGIN_VERIFY_SECRET la configuración es inválida
  const { child } = await start(fake, dir, { DATABASE_PATH: ':memory:' });
  const code = await child.exited;
  await fake.stop();
  const [reported] = fake.initErrors;
  check(
    'error de arranque reportado a /init/error y salida con código 1',
    code === 1 && reported?.errorType === 'Runtime.InitError' && JSON.stringify(reported.body).includes('ORIGIN_VERIFY_SECRET'),
    { code, initErrors: fake.initErrors },
  );
}

if (!(await Bun.file(binary).exists())) {
  console.error(`No existe ${binary}: primero bun run build:lambda -- --arch=${HOST_ARCH}`);
  process.exit(1);
}

const dir = await mkdtemp(join(tmpdir(), 'clothes-lambda-smoke-'));
try {
  console.log(`Prueba de humo de ${binary}${image ? ` en ${image} (${await dockerPlatform()})` : ''}`);
  await happyPath(dir);
  await initError(dir);
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log(failures === 0 ? 'Todo bien.' : `${failures} comprobaciones fallaron.`);
process.exit(failures === 0 ? 0 : 1);
