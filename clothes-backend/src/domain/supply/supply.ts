import * as z from 'zod';
import { SUPPLY_STATES, type SupplyState } from '@/domain/catalog/states';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { nullable, text } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';

export interface SupplySnapshot extends EntitySnapshot {
  name: string;
  stock: number;
  state: SupplyState;
  supplierId: string | null;
}

export interface SupplyView extends SupplySnapshot {
  supplier: { id: string; name: string } | null;
  ordersCount: number;
}

export interface CreateSupplyInput {
  name: string;
  stock?: number;
  state: SupplyState;
  supplierId?: string | null;
}

export type UpdateSupplyInput = Partial<CreateSupplyInput>;

export const SUPPLY_LIST = listSpec(['name', 'supplier'], ['name', 'stock', 'state', 'ordersCount', 'createdAt']);

// Mismas reglas y mensajes que `clothes/types/supply/schemas.ts`
const fields = {
  name: text(2, 64, { short: 'El nombre es demasiado corto', long: 'El nombre es demasiado largo' }),
  stock: z
    .number('El stock debe ser un número')
    .refine(Number.isInteger, 'El stock debe ser un número entero')
    .min(0, 'El stock no puede ser negativo')
    .default(0),
  state: z.enum(SUPPLY_STATES.values as [SupplyState, ...SupplyState[]], 'El estado es requerido'),
  supplierId: nullable(z.string()),
};

const createSchema = z.object(fields);
const updateSchema = createSchema.partial();

export class Supply extends Entity<SupplySnapshot> {
  static create(input: CreateSupplyInput, meta: EntityMeta): Supply {
    return new Supply(newProps(createSchema, input, meta));
  }

  static restore(snapshot: SupplySnapshot): Supply {
    return new Supply({ ...snapshot });
  }

  update(changes: UpdateSupplyInput, now: Date): Supply {
    return new Supply(changedProps(this.props, updateSchema, changes, now));
  }
}
