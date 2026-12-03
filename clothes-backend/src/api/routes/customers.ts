import * as z from 'zod';
import type { Container } from '@/container';
import { CUSTOMER_LIST } from '@/domain/customer/customer';
import { readJson } from '../request';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  firstName: shape.text,
  lastName: shape.text,
  phone: shape.text,
  email: shape.text.nullish(),
  birthdate: shape.text.nullish(),
  tastes: shape.text.nullish(),
});

const linkBody = z.object({ eventIds: shape.ids });

/** Clientes, su carga desde Excel, su cuenta, sus compras y sus eventos */
export function customerRoutes(
  customers: Container['customers'],
  customerEvents: Container['customerEvents'],
  accounts: Container['accounts'],
  sales: Container['sales'],
) {
  return resourceRoutes(customers, {
    list: CUSTOMER_LIST,
    create: createBody,
    update: createBody.partial(),
    bulk: customers,
    extra: (app) => {
      app
        .get('/:id/account', async (c) => c.json({ data: await accounts.ofCustomer.execute(c.req.param('id')) }))
        .get('/:id/sales', async (c) => c.json({ data: await sales.ofCustomer.execute(c.req.param('id')) }))
        .get('/:id/events', async (c) => c.json({ data: await customerEvents.list.execute(c.req.param('id')) }))
        .post('/:id/events', async (c) => {
          const { eventIds } = await readJson(c, linkBody);
          return c.json({ data: await customerEvents.link.execute(c.req.param('id'), eventIds) }, 201);
        })
        .delete('/:id/events/:eventId', async (c) => {
          await customerEvents.unlink.execute(c.req.param('id'), c.req.param('eventId'));
          return c.body(null, 204);
        });
    },
  });
}
