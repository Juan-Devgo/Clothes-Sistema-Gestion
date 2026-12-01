import * as z from 'zod';
import type { DiscountType, PricingPromo } from '@/domain/pricing/pricing';
import { toDayKey, type DayKey } from '@/domain/shared/dates';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { ValidationError, type FieldErrors } from '@/domain/shared/errors';
import { day, text } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';

export interface PromoSnapshot extends EntitySnapshot {
  name: string;
  description: string;
  discountType: DiscountType;
  /** `percentage`: porcentaje entero (1..100). `fixed`: unidades mínimas */
  discountValue: number;
  /** Las promociones migradas pueden no tener vigencia */
  validFrom: DayKey | null;
  validTo: DayKey | null;
  /** Productos a los que aplica, ordenados */
  productIds: string[];
}

export interface PromoView extends PromoSnapshot {
  productsCount: number;
}

export interface CreatePromoInput {
  name: string;
  description?: string | null;
  discountType: DiscountType;
  discountValue: number;
  validFrom: string;
  validTo: string;
  productIds?: readonly string[];
}

export type UpdatePromoInput = Partial<CreatePromoInput>;

export const PROMO_LIST = listSpec(
  ['name', 'description'],
  ['name', 'discountValue', 'validFrom', 'validTo', 'createdAt'],
);

// Mismas reglas y mensajes que `clothes/types/promo/schemas.ts`
const createSchema = z.object({
  name: text(2, 100, { short: 'El nombre es demasiado corto', long: 'El nombre es demasiado largo' }),
  description: z
    .string('Debe ser texto')
    .trim()
    .max(500, 'La descripción es demasiado larga')
    .nullish()
    .transform((value) => value ?? ''),
  discountType: z.enum(['percentage', 'fixed'], 'Tipo de descuento inválido'),
  discountValue: z
    .number('Debe ser un número')
    .refine(Number.isInteger, 'El valor del descuento debe ser un número entero')
    .positive('El valor del descuento debe ser mayor a 0'),
  validFrom: day,
  validTo: day,
  productIds: z
    .array(z.string('Debe ser texto'))
    .default([])
    .transform((ids) => [...new Set(ids)].sort((a, b) => a.localeCompare(b))),
});
const updateSchema = createSchema.partial();

type Rules = Pick<PromoSnapshot, 'discountType' | 'discountValue' | 'validFrom' | 'validTo'>;

/** Reglas entre campos, sobre el resultado: un cambio parcial se compara con lo que ya había */
function rangeAndCapErrors(props: Rules): FieldErrors {
  const errors: FieldErrors = {};
  if (props.discountType === 'percentage' && props.discountValue > 100) {
    errors.discountValue = ['El porcentaje no puede ser mayor a 100'];
  }
  if (props.validFrom && props.validTo && props.validTo < props.validFrom) {
    errors.validTo = ['La fecha final debe ser igual o posterior a la inicial'];
  }
  return errors;
}

function throwIfAny(errors: FieldErrors): void {
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
}

export class Promo extends Entity<PromoSnapshot> {
  /** Una promoción nueva no puede empezar antes de hoy */
  static create(input: CreatePromoInput, meta: EntityMeta): Promo {
    const props = newProps(createSchema, input, meta);
    const errors = rangeAndCapErrors(props);
    if (props.validFrom < toDayKey(meta.now)) {
      errors.validFrom = ['La fecha de inicio no puede ser anterior a hoy'];
    }
    throwIfAny(errors);
    return new Promo(props);
  }

  static restore(snapshot: PromoSnapshot): Promo {
    return new Promo({ ...snapshot, productIds: [...snapshot.productIds] });
  }

  /** Al editar, el inicio no puede quedar antes del día en que se creó */
  update(changes: UpdatePromoInput, now: Date): Promo {
    const next = changedProps(this.props, updateSchema, changes, now);
    const errors = rangeAndCapErrors(next);
    if (changes.validFrom !== undefined && next.validFrom && next.validFrom < toDayKey(this.props.createdAt)) {
      errors.validFrom = ['La fecha de inicio no puede ser anterior a la fecha de creación de la promoción'];
    }
    throwIfAny(errors);
    return new Promo(next);
  }

  toPricing(): PricingPromo {
    const { id, name, discountType, discountValue, validFrom, validTo } = this.props;
    return { id, name, discountType, discountValue, validFrom, validTo };
  }
}
