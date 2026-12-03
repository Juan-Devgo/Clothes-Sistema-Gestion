import { createConfiguredApp } from '@/bootstrap';
import { loadEnv } from '@/config/env';

const env = loadEnv();
const { app } = await createConfiguredApp(env);

const server = Bun.serve({ port: env.PORT, fetch: app.fetch });

console.log(`API escuchando en ${server.url}`);
