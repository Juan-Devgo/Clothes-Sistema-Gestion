import type { S3ObjectClient } from '@/infrastructure/storage/s3-photo-storage';

/** Un error de S3 como los que lanza `Bun.S3Client` (`name` `S3Error` y `code`) */
export function s3Error(code: string): Error {
  return Object.assign(new Error(code), { name: 'S3Error', code });
}

export interface StoredObject {
  bytes: Uint8Array;
  type: string;
}

/** Doble de `Bun.S3Client` en memoria, con el comportamiento de S3 ante lo que no existe */
export class FakeS3Client implements S3ObjectClient {
  readonly objects = new Map<string, StoredObject>();
  /** Error del servicio que devolverá la próxima llamada (p. ej. `AccessDenied`) */
  failNext: string | null = null;
  /** Lo que hace un servicio compatible que responde 404 al borrar lo que no existe */
  strictDelete = false;

  async write(path: string, data: Uint8Array, options: { type: string }): Promise<number> {
    this.throwIfFailing();
    this.objects.set(path, { bytes: new Uint8Array(data), type: options.type });
    return data.byteLength;
  }

  file(path: string) {
    return {
      arrayBuffer: async (): Promise<ArrayBuffer> => {
        this.throwIfFailing();
        const object = this.objects.get(path);
        if (!object) throw s3Error('NoSuchKey');
        return object.bytes.slice().buffer;
      },
    };
  }

  async delete(path: string): Promise<void> {
    this.throwIfFailing();
    if (this.strictDelete && !this.objects.has(path)) throw s3Error('NoSuchKey');
    this.objects.delete(path);
  }

  private throwIfFailing(): void {
    if (this.failNext === null) return;
    const code = this.failNext;
    this.failNext = null;
    throw s3Error(code);
  }
}

/**
 * Un servidor local que imita la API REST de S3 (rutas `/<bucket>/<clave>`)
 * para probar `Bun.S3Client` de verdad sin salir de la máquina.
 */
export function startFakeS3Server() {
  const objects = new Map<string, StoredObject>();
  const notFound = () =>
    new Response('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code></Error>', {
      status: 404,
      headers: { 'content-type': 'application/xml' },
    });

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      switch (request.method) {
        case 'PUT':
          objects.set(path, {
            bytes: new Uint8Array(await request.arrayBuffer()),
            type: request.headers.get('content-type') ?? '',
          });
          return new Response(null, { status: 200, headers: { etag: '"fake"' } });
        case 'GET': {
          const object = objects.get(path);
          return object ? new Response(object.bytes, { headers: { 'content-type': object.type } }) : notFound();
        }
        case 'DELETE':
          objects.delete(path);
          return new Response(null, { status: 204 });
        default:
          return new Response(null, { status: 405 });
      }
    },
  });

  return { objects, endpoint: server.url.href, stop: () => server.stop(true) };
}
