import * as z from 'zod';
import type { Container } from '@/container';
import { PROMO_LIST } from '@/domain/promo/promo';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  name: shape.text,
  description: shape.text.nullish(),
  discountType: shape.text,
  discountValue: shape.number,
  validFrom: shape.text,
  validTo: shape.text,
  productIds: shape.ids.optional(),
});

export function promoRoutes(promos: Container['promos']) {
  // El dominio revisa que el tipo de descuento sea uno de los permitidos
  type Create = Parameters<typeof promos.create.execute>[0];
  type Update = Parameters<typeof promos.update.execute>[1];

  return resourceRoutes(promos, {
    list: PROMO_LIST,
    create: createBody as z.ZodType<Create>,
    update: createBody.partial() as z.ZodType<Update>,
    bulk: promos,
  });
}
