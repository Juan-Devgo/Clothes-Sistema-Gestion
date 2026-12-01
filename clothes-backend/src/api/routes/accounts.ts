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
    .get('/:id', (c) => c.json({ data: accounts.get.execute(c.req.param('id')) }))
    .get('/:id/summaries', (c) => c.json({ data: accounts.summaries.execute(c.req.param('id')) }))
    .get('/:id/payments', (c) => c.json({ data: payments.list.execute(c.req.param('id')) }))
    .post('/:id/payments', async (c) => {
      const body = await readJson(c, paymentBody);
      return c.json({ data: payments.create.execute(c.req.param('id'), body) }, 201);
    })
    .get('/:id/products', (c) => c.json({ data: details.ofAccount.execute(c.req.param('id')) }))
    .post('/:id/products', async (c) => {
      const body = await readJson(c, productsBody);
      return c.json({ data: details.add.execute(c.req.param('id'), body) }, 201);
    });
}
