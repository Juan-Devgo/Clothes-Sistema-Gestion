import { Hono } from 'hono';
import type { Container } from '@/container';

/** `GET /` con `range`, `currency` y `stockLow` en el query string */
export function dashboardRoutes(dashboard: Container['dashboard']) {
  return new Hono().get('/', async (c) => {
    const { range, currency, stockLow } = c.req.query();
    return c.json({ data: await dashboard.execute({ range, currency, stockLow }) });
  });
}
