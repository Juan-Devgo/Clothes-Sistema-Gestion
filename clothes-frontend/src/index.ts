/**
 * Servidor del frontend: sirve la SPA y reenvía `/api/*` y `/health` al
 * backend, así el navegador habla con un solo origen.
 */
import { serve } from 'bun';
import index from './index.html';
import { loadEnv } from './server/env';
import { createApiProxy } from './server/proxy';

const env = loadEnv();
const proxy = createApiProxy(env.API_URL);

const server = serve({
  port: env.PORT,
  routes: {
    '/api/*': proxy,
    '/health': proxy,
    // Todo lo demás es la SPA: el router del navegador resuelve la ruta.
    '/*': index,
  },
  development: env.NODE_ENV !== 'production' && {
    hmr: true,
    console: true,
  },
});

console.log(`Frontend en ${server.url} (API: ${env.API_URL})`);
