import { Promo, type UpdatePromoInput } from '@/domain/promo/promo';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import { NotFoundError } from '@/domain/shared/errors';
import { bulkUseCases } from '../shared/bulk';
import { crudUseCases, type UseCaseDeps } from '../shared/crud';
import { saveErrors } from '../shared/errors';

/**
 * Borrar una promoción no cambia lo ya vendido: el detalle guarda su precio y
 * solo pierde la referencia (`ON DELETE SET NULL`).
 */
export function buildPromoUseCases(promos: PromoRepository, deps: UseCaseDeps) {
  const module = {
    repository: promos,
    create: Promo.create,
    update: (promo: Promo, changes: UpdatePromoInput, now: Date) => promo.update(changes, now),
    notFound: () => new NotFoundError('La promoción no existe.'),
    saveErrors: saveErrors({
      duplicate: 'Ya existe una promoción con esos datos.',
      reference: { productIds: 'Uno de los productos no existe.' },
    }),
  };

  return { ...crudUseCases(module, deps), ...bulkUseCases(module, deps) };
}
