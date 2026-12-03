import * as z from 'zod';
import type { Container } from '@/container';
import { SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  name: shape.text,
  phone: shape.text.nullish(),
  email: shape.text.nullish(),
  offeredProducts: shape.text,
  locationId: shape.text.nullish(),
});

export function supplierRoutes(useCases: Container['suppliers']) {
  return resourceRoutes(useCases, {
    list: SUPPLIER_LIST,
    create: createBody,
    update: createBody.partial(),
    extra: (app) => {
      app.get('/options', async (c) => c.json({ data: await useCases.options.execute() }));
    },
  });
}
