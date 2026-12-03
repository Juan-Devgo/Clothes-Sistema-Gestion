import * as z from 'zod';
import type { Container } from '@/container';
import { SUPPLY_LIST } from '@/domain/supply/supply';
import { readJson } from '../request';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  name: shape.text,
  stock: shape.number.optional(),
  state: shape.text,
  supplierId: shape.text.nullish(),
});

const orderBody = z.object({ quantity: shape.number });

/** Insumos y, anidados, sus pedidos */
export function supplyRoutes(supplies: Container['supplies'], orders: Container['orders']) {
  return resourceRoutes(supplies, {
    list: SUPPLY_LIST,
    // El dominio revisa que el estado sea uno del catálogo
    create: createBody as z.ZodType<Parameters<typeof supplies.create.execute>[0]>,
    update: createBody.partial() as z.ZodType<Parameters<typeof supplies.update.execute>[1]>,
    extra: (app) => {
      app
        .get('/states', (c) => c.json({ data: supplies.states.execute() }))
        .get('/:supplyId/orders', async (c) => c.json({ data: await orders.list.execute(c.req.param('supplyId')) }))
        .post('/:supplyId/orders', async (c) => {
          const body = await readJson(c, orderBody);
          return c.json({ data: await orders.create.execute(c.req.param('supplyId'), body) }, 201);
        })
        .patch('/:supplyId/orders/:orderId', async (c) => {
          const body = await readJson(c, orderBody.partial());
          return c.json({ data: await orders.update.execute(c.req.param('supplyId'), c.req.param('orderId'), body) });
        })
        .delete('/:supplyId/orders/:orderId', async (c) => {
          await orders.delete.execute(c.req.param('supplyId'), c.req.param('orderId'));
          return c.body(null, 204);
        });
    },
  });
}
