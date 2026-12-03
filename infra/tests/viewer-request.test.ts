import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * La CloudFront Function es un script suelto (sin módulos), como la exige
 * cloudfront-js-2.0. Aquí se arma igual que en Terraform (`cdn.tf`: se
 * reemplaza la línea de ALLOWED por la lista) y se exporta `handler` en una
 * copia temporal para probarla.
 */
const SOURCE_PATH = join(import.meta.dir, '../cloudfront/viewer-request.js');
const PLACEHOLDER = 'const ALLOWED = [];';
const source = await Bun.file(SOURCE_PATH).text();

interface Header {
  value: string;
}

interface CfRequest {
  method: string;
  uri: string;
  querystring: Record<string, unknown>;
  headers: Record<string, Header>;
  cookies: Record<string, unknown>;
}

interface CfResponse {
  statusCode: number;
  statusDescription: string;
  headers: Record<string, Header>;
  body: string;
}

type Handler = (event: { viewer: { ip: string }; request: CfRequest }) => CfRequest | CfResponse;

const workDir = mkdtempSync(join(tmpdir(), 'viewer-request-'));
const requireFrom = createRequire(join(workDir, 'index.js'));
let built = 0;

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

/** El código que Terraform sube a CloudFront para esta lista */
function rendered(allowed: string[]): string {
  return source.replace(PLACEHOLDER, `const ALLOWED = ${JSON.stringify(allowed)};`);
}

function handlerFor(allowed: string[]): Handler {
  built += 1;
  const file = join(workDir, `viewer-request-${built}.cjs`);
  writeFileSync(file, `${rendered(allowed)}\nmodule.exports = handler;\n`);
  return requireFrom(file) as Handler;
}

function request(uri: string): CfRequest {
  return { method: 'GET', uri, querystring: {}, headers: { host: { value: 'example.cloudfront.net' } }, cookies: {} };
}

function call(handler: Handler, ip: string, uri = '/') {
  return handler({ viewer: { ip }, request: request(uri) });
}

const isResponse = (result: CfRequest | CfResponse): result is CfResponse => 'statusCode' in result;

function expectAllowed(handler: Handler, ip: string): void {
  expect(isResponse(call(handler, ip, '/api/me'))).toBe(false);
}

function expectDenied(handler: Handler, ip: string): void {
  const result = call(handler, ip, '/api/me');
  expect(isResponse(result) && result.statusCode).toBe(403);
}

describe('código para CloudFront', () => {
  test('tiene la línea que Terraform reemplaza, una sola vez', () => {
    expect(source.split(PLACEHOLDER)).toHaveLength(2);
  });

  test('cabe en el límite de 10 KB con una lista larga', () => {
    const many = Array.from({ length: 20 }, (_, i) => `2001:db8:${i.toString(16)}::/48`);
    expect(new TextEncoder().encode(rendered(many)).length).toBeLessThan(10 * 1024);
  });

  test('no usa lo que cloudfront-js-2.0 no admite', () => {
    expect(source).not.toMatch(/\brequire\(|\bimport\b|\bexport\b|\bfor\s*\([^)]*\bof\b|\.\.\.\w/);
  });
});

describe('IPv4', () => {
  test('IP exacta', () => {
    const handler = handlerFor(['203.0.113.7']);
    expectAllowed(handler, '203.0.113.7');
    expectDenied(handler, '203.0.113.8');
  });

  test('rango CIDR en el borde de un byte', () => {
    const handler = handlerFor(['198.51.100.0/24']);
    expectAllowed(handler, '198.51.100.0');
    expectAllowed(handler, '198.51.100.255');
    expectDenied(handler, '198.51.101.0');
  });

  test('rango CIDR que corta un byte', () => {
    const handler = handlerFor(['10.20.32.0/19']);
    expectAllowed(handler, '10.20.32.1');
    expectAllowed(handler, '10.20.63.254');
    expectDenied(handler, '10.20.64.0');
    expectDenied(handler, '10.20.31.255');
  });

  test('/32 es una sola IP y /0 deja pasar toda IPv4 (pero no IPv6)', () => {
    expectAllowed(handlerFor(['192.0.2.1/32']), '192.0.2.1');
    expectDenied(handlerFor(['192.0.2.1/32']), '192.0.2.2');
    const all = handlerFor(['0.0.0.0/0']);
    expectAllowed(all, '8.8.8.8');
    expectDenied(all, '2001:db8::1');
  });

  test('IPv4 mapeada en IPv6 se compara como IPv4', () => {
    expectAllowed(handlerFor(['203.0.113.7']), '::ffff:203.0.113.7');
    expectAllowed(handlerFor(['::ffff:203.0.113.0/120']), '203.0.113.99');
  });
});

describe('IPv6', () => {
  test('IP exacta, en cualquier forma de escribirla', () => {
    const handler = handlerFor(['2001:db8::1']);
    expectAllowed(handler, '2001:db8::1');
    expectAllowed(handler, '2001:0DB8:0000:0000:0000:0000:0000:0001');
    expectDenied(handler, '2001:db8::2');
  });

  test('prefijo /64 de una casa', () => {
    const handler = handlerFor(['2001:db8:abcd:12::/64']);
    expectAllowed(handler, '2001:db8:abcd:12:1c2d:3e4f:5a6b:7c8d');
    expectDenied(handler, '2001:db8:abcd:13::1');
  });

  test('prefijo que corta un grupo', () => {
    const handler = handlerFor(['2001:db8:ab00::/40']);
    expectAllowed(handler, '2001:db8:abff:ffff::1');
    expectDenied(handler, '2001:db8:ac00::1');
  });

  test('una IPv6 no coincide con una lista solo IPv4', () => {
    expectDenied(handlerFor(['203.0.113.0/24']), '2001:db8::1');
  });

  test('lista mixta', () => {
    const handler = handlerFor(['203.0.113.7', '2001:db8:1::/48']);
    expectAllowed(handler, '203.0.113.7');
    expectAllowed(handler, '2001:db8:1:ffff::1');
    expectDenied(handler, '198.51.100.1');
  });
});

describe('entradas y visitantes inválidos', () => {
  test.each([['300.1.1.1'], ['1.2.3'], ['1.2.3.4/33'], ['2001:db8::/129'], ['2001:db8:::1'], ['1::2::3'], ['abc'], ['']])(
    'la entrada %p no deja pasar a nadie',
    (entry) => {
      expectDenied(handlerFor([entry]), '1.2.3.4');
      expectDenied(handlerFor([entry]), '2001:db8::1');
    },
  );

  test('una lista vacía no deja pasar a nadie', () => {
    expectDenied(handlerFor([]), '203.0.113.7');
  });

  test('una IP del visitante ilegible se rechaza', () => {
    const handler = handlerFor(['0.0.0.0/0', '::/0']);
    expectDenied(handler, '');
    expectDenied(handler, 'not-an-ip');
    expectDenied(handler, '1:2:3:4:5:6:7:8:9');
  });

  test('espacios alrededor de una entrada no la invalidan', () => {
    expectAllowed(handlerFor([' 203.0.113.7 ']), '203.0.113.7');
  });
});

describe('respuesta', () => {
  const handler = handlerFor(['203.0.113.7']);

  test('denegado en la API: 403 en JSON con la forma de los errores del backend', () => {
    const result = call(handler, '198.51.100.1', '/api/products') as CfResponse;
    expect(result.statusCode).toBe(403);
    expect(result.headers['content-type']?.value).toStartWith('application/json');
    expect(result.headers['cache-control']?.value).toBe('no-store');
    expect(JSON.parse(result.body)).toEqual({ error: { code: 'FORBIDDEN', message: 'Acceso no permitido.' } });
  });

  test('denegado en la SPA: 403 en texto', () => {
    const result = call(handler, '198.51.100.1', '/control-panel') as CfResponse;
    expect(result.statusCode).toBe(403);
    expect(result.headers['content-type']?.value).toStartWith('text/plain');
    expect(result.body).toBe('Acceso no permitido.');
  });

  test.each([['/api/products'], ['/api/products/p-1/photo'], ['/health']])('la API pasa sin cambios: %s', (uri) => {
    const before = request(uri);
    expect(handler({ viewer: { ip: '203.0.113.7' }, request: request(uri) })).toEqual(before);
  });

  test.each([['/'], ['/login'], ['/control-panel/products'], ['/control-panel/customers/abc-123/'], ['/apis']])(
    'una ruta de la SPA va a /index.html: %s',
    (uri) => {
      const result = call(handler, '203.0.113.7', uri) as CfRequest;
      expect(result.uri).toBe('/index.html');
    },
  );

  test.each([['/index.html'], ['/chunk-d1jn76b8.js'], ['/chunk-h46866vv.css'], ['/favicon-knvy0cy5.ico'], ['/assets/logo.png']])(
    'un archivo pasa sin cambios: %s',
    (uri) => {
      const result = call(handler, '203.0.113.7', uri) as CfRequest;
      expect(result.uri).toBe(uri);
    },
  );
});
