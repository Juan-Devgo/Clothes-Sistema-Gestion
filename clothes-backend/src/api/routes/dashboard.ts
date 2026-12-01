import { Hono } from 'hono';
import type { Container } from '@/container';

/** `GET /` con `range`, `currency` y `stockLow` en el query string */
export function dashboardRoutes(dashboard: Container['dashboard']) {
  return new Hono().get('/', (c) => {
    const { range, currency, stockLow } = c.req.query();
    return c.json({ data: dashboard.execute({ range, currency, stockLow }) });
  });
}
