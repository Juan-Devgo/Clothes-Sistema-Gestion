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
    .get('/', (c) => c.json({ data: useCases.list.execute() }))
    .get('/:id', (c) => c.json({ data: useCases.get.execute(c.req.param('id')) }))
    .post('/', async (c) => {
      const body = await readJson(c, createBody);
      return c.json({ data: useCases.create.execute(body) }, 201);
    })
    .patch('/:id', async (c) => {
      const body = await readJson(c, updateBody);
      return c.json({ data: useCases.update.execute(c.req.param('id'), body) });
    })
    .delete('/:id', (c) => {
      useCases.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });
}
