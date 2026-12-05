import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { SALE_LIST } from '@/domain/sale/sale';
import type { SaleListQuery } from '@/domain/sale/sale-repository';
import { parseListQuery } from '@/domain/shared/list-query';
import { readJson } from '../request';
import { itemBody } from './accounts';
import { idsParam, shape } from './crud';

const createBody = z.object({
  customerId: shape.text,
  method: shape.text.nullish(),
  description: shape.text.nullish(),
  adjustmentMinor: shape.number.optional(),
  items: shape.list(itemBody),
  firstPayment: z.object({ amountMinor: shape.number, method: shape.text }).nullish(),
});

const updateBody = z.object({
  method: shape.text.nullish(),
  description: shape.text.nullish(),
  adjustmentMinor: shape.number.optional(),
  items: shape.list(itemBody.extend({ id: shape.text.optional() })).optional(),
});

const noteBody = z.object({ description: shape.text, productNames: shape.ids.optional() });

const deleteManyBody = z.object({ ids: shape.ids });

/**
 * Ventas. Crear responde la venta y, si lo fiado se sumó a una compra
 * abierta, cuál fue (`mergedIntoSaleId`) para que el frontend lo avise.
 */
export function saleRoutes(sales: Container['sales']) {
  return new Hono()
    .get('/methods', (c) => c.json({ data: sales.methods.execute() }))
    .get('/states', (c) => c.json({ data: sales.states.execute() }))
    .get('/export', async (c) => c.json({ data: await sales.export.execute(idsParam(c)) }))
    .delete('/bulk', async (c) => {
      const { ids } = await readJson(c, deleteManyBody);
      return c.json({ data: await sales.deleteMany.execute(ids) });
    })
    .get('/', async (c) =>
      c.json(await sales.list.execute(parseListQuery(SALE_LIST, c.req.query()) as SaleListQuery)),
    )
    .post('/', async (c) => {
      const { sale, ...merge } = await sales.create.execute(await readJson(c, createBody));
      return c.json({ data: sale, ...merge }, 201);
    })
    .get('/:id', async (c) => c.json({ data: await sales.get.execute(c.req.param('id')) }))
    .patch('/:id', async (c) => {
      const body = await readJson(c, updateBody);
      return c.json({ data: await sales.update.execute(c.req.param('id'), body) });
    })
    .post('/:id/notes', async (c) => {
      const body = await readJson(c, noteBody);
      return c.json({ data: await sales.appendNote.execute(c.req.param('id'), body) });
    })
    .delete('/:id', async (c) => {
      await sales.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });
}
