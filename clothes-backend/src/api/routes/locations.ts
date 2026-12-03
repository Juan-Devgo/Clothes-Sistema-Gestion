import { Hono } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { readJson } from '../request';

const text = z.string('Debe ser texto');

const createBody = z.object({
  name: text,
  label: text,
  description: text.nullish(),
});

const updateBody = createBody.partial();

export function locationRoutes(useCases: Container['locations']) {
  return new Hono()
    .get('/', async (c) => c.json({ data: await useCases.list.execute() }))
    .get('/:id', async (c) => c.json({ data: await useCases.get.execute(c.req.param('id')) }))
    .post('/', async (c) => {
      const body = await readJson(c, createBody);
      return c.json({ data: await useCases.create.execute(body) }, 201);
    })
    .patch('/:id', async (c) => {
      const body = await readJson(c, updateBody);
      return c.json({ data: await useCases.update.execute(c.req.param('id'), body) });
    })
    .delete('/:id', async (c) => {
      await useCases.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });
}
