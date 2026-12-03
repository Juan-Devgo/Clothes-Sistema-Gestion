import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { readJson } from '../request';
import { shape } from './crud';

const paymentBody = z.object({ amountMinor: shape.number, method: shape.text, saleId: shape.text.nullish() });
export const itemBody = z.object({ productId: shape.text, quantity: shape.number, state: shape.text.optional() });
const productsBody = z.object({ saleId: shape.text, items: shape.list(itemBody) });

/** Cuentas de los clientes: su libro, sus abonos y los productos cargados a ellas */
export function accountRoutes(
  accounts: Container['accounts'],
  payments: Container['payments'],
  details: Container['details'],
) {
  return new Hono()
    .get('/:id', async (c) => c.json({ data: await accounts.get.execute(c.req.param('id')) }))
    .get('/:id/summaries', async (c) => c.json({ data: await accounts.summaries.execute(c.req.param('id')) }))
    .get('/:id/payments', async (c) => c.json({ data: await payments.list.execute(c.req.param('id')) }))
    .post('/:id/payments', async (c) => {
      const body = await readJson(c, paymentBody);
      return c.json({ data: await payments.create.execute(c.req.param('id'), body) }, 201);
    })
    .get('/:id/products', async (c) => c.json({ data: await details.ofAccount.execute(c.req.param('id')) }))
    .post('/:id/products', async (c) => {
      const body = await readJson(c, productsBody);
      return c.json({ data: await details.add.execute(c.req.param('id'), body) }, 201);
    });
}
