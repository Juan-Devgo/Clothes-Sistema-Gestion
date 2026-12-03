import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { readJson } from '../request';
import { shape } from './crud';

const paidUnitsBody = z.object({ paidQuantity: shape.number });

/** Un producto vendido o cargado a una cuenta */
export function detailRoutes(details: Container['details']) {
  return new Hono()
    .put('/:id/paid-units', async (c) => {
      const body = await readJson(c, paidUnitsBody);
      return c.json({ data: await details.setPaidUnits.execute(c.req.param('id'), body) });
    })
    .delete('/:id', async (c) => {
      await details.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });
}
