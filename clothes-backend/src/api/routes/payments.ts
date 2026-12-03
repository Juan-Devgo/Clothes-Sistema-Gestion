import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { readJson } from '../request';
import { shape } from './crud';

const changesBody = z.object({ amountMinor: shape.number.optional(), method: shape.text.optional() });

/** Un abono ya registrado; se crean desde su cuenta (`POST /api/accounts/:id/payments`) */
export function paymentRoutes(payments: Container['payments']) {
  return new Hono()
    .patch('/:id', async (c) => {
      const body = await readJson(c, changesBody);
      return c.json({ data: await payments.update.execute(c.req.param('id'), body) });
    })
    .delete('/:id', async (c) => {
      await payments.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });
}
