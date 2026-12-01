/**
 * DOM de happy-dom para los tests de componentes.
 *
 * happy-dom reemplaza `fetch`, `Request`, `Response` y `Headers` por los suyos;
 * se devuelven los de Bun para que los tests del servidor (proxy) y del cliente
 * HTTP sigan usando las clases reales.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';

const native = {
  fetch: globalThis.fetch,
  Request: globalThis.Request,
  Response: globalThis.Response,
  Headers: globalThis.Headers,
};

GlobalRegistrator.register({ url: 'http://localhost:3000/' });

Object.assign(globalThis, native);
