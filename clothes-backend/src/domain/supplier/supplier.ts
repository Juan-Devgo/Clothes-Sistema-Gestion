import * as z from 'zod';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { email, nullable, phone, text } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';

export interface SupplierSnapshot extends EntitySnapshot {
  name: string;
  /** E.164: `+573001234567` */
  phone: string | null;
  email: string | null;
  offeredProducts: string;
  locationId: string | null;
}

/** Proveedor con su ubicación y el total de pedidos de todos sus insumos */
export interface SupplierView extends SupplierSnapshot {
  location: { id: string; name: string; label: string } | null;
  ordersCount: number;
}

export interface SupplierOption {
  id: string;
  name: string;
}

export interface CreateSupplierInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  offeredProducts: string;
  locationId?: string | null;
}

export type UpdateSupplierInput = Partial<CreateSupplierInput>;

export const SUPPLIER_LIST = listSpec(
  ['name', 'offeredProducts', 'location'],
  ['name', 'phone', 'email', 'ordersCount', 'createdAt'],
);

// Mismas reglas y mensajes que `clothes/types/supplier/schemas.ts`. `orders_count`
// ya no se escribe: se calcula desde los pedidos.
const fields = {
  name: text(2, 64, { short: 'El nombre es demasiado corto', long: 'El nombre es demasiado largo' }),
  phone: nullable(phone('El teléfono debe estar en formato E.164 (ej: +573001234567)')),
  email: nullable(email('Correo electrónico inválido')),
  offeredProducts: text(2, 512, {
    short: 'Describe brevemente los productos ofrecidos',
    long: 'La descripción es demasiado larga',
  }),
  locationId: nullable(z.string()),
};

const createSchema = z.object(fields);
const updateSchema = createSchema.partial();

export class Supplier extends Entity<SupplierSnapshot> {
  static create(input: CreateSupplierInput, meta: EntityMeta): Supplier {
    return new Supplier(newProps(createSchema, input, meta));
  }

  static restore(snapshot: SupplierSnapshot): Supplier {
    return new Supplier({ ...snapshot });
  }

  update(changes: UpdateSupplierInput, now: Date): Supplier {
    return new Supplier(changedProps(this.props, updateSchema, changes, now));
  }
}
