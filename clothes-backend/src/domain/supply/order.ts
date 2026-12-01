import * as z from 'zod';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';

/** Pedido de un insumo. Registrarlo no cambia el stock del insumo. */
export interface OrderSnapshot extends EntitySnapshot {
  supplyId: string;
  quantity: number;
}

export interface OrderInput {
  quantity: number;
}

const createSchema = z.object({
  quantity: z
    .number('La cantidad debe ser un número')
    .refine(Number.isInteger, 'La cantidad debe ser un número entero')
    .min(1, 'El pedido debe traer al menos una unidad'),
});
const updateSchema = createSchema.partial();

export class Order extends Entity<OrderSnapshot> {
  static create(input: OrderInput, meta: EntityMeta & { supplyId: string }): Order {
    return new Order({ ...newProps(createSchema, input, meta), supplyId: meta.supplyId });
  }

  static restore(snapshot: OrderSnapshot): Order {
    return new Order({ ...snapshot });
  }

  get supplyId(): string {
    return this.props.supplyId;
  }

  update(changes: Partial<OrderInput>, now: Date): Order {
    return new Order(changedProps(this.props, updateSchema, changes, now));
  }
}
