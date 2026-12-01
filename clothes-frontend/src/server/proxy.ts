import type { ApiErrorBody } from '@/lib/api/client';

/** Cabeceras que no se reenvían: las arma de nuevo `fetch` o dependen de la conexión */
const HOP_BY_HOP = ['host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length'];

/**
 * Reenvía `/api/*` y `/health` al backend conservando método, ruta, query,
 * cookies y cuerpo. Así el navegador solo habla con un origen.
 */
export function createApiProxy(target: string) {
  return async function proxy(request: Request): Promise<Response> {
    const incoming = new URL(request.url);
    const url = new URL(`${incoming.pathname}${incoming.search}`, target);

    const headers = new Headers(request.headers);
    for (const name of HOP_BY_HOP) headers.delete(name);

    try {
      const upstream = await fetch(url, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
      });
      // `fetch` ya descomprimió el cuerpo: esas cabeceras ya no son ciertas.
      const responseHeaders = new Headers(upstream.headers);
      responseHeaders.delete('content-encoding');
      responseHeaders.delete('content-length');
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    } catch {
      return Response.json(
        { error: { code: 'BAD_GATEWAY', message: 'No se pudo conectar con el servidor.' } } satisfies ApiErrorBody,
        { status: 502 },
      );
    }
  };
}
