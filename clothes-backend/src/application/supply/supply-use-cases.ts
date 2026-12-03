import { SUPPLY_STATES, type SupplyState } from '@/domain/catalog/states';
import { NotFoundError } from '@/domain/shared/errors';
import type { Clock, IdGenerator } from '@/domain/shared/ports';
import { Order, type OrderInput, type OrderSnapshot } from '@/domain/supply/order';
import { Supply, type UpdateSupplyInput } from '@/domain/supply/supply';
import type { OrderRepository, SupplyRepository } from '@/domain/supply/supply-repository';
import { crudUseCases, type UseCaseDeps } from '../shared/crud';
import { guarded, saveErrors } from '../shared/errors';

const supplyNotFound = () => new NotFoundError('El insumo no existe.');
const orderNotFound = () => new NotFoundError('El pedido no existe.');

export interface SupplyStateOption {
  code: SupplyState;
  label: string;
  description: string;
}

/** Estados de insumo para el selector del formulario */
export class ListSupplyStates {
  execute(): SupplyStateOption[] {
    return SUPPLY_STATES.values.map((code) => ({ code, ...SUPPLY_STATES.entries[code] }));
  }
}

/** Un pedido solo se encuentra a través de su insumo */
async function orderOf(orders: OrderRepository, supplyId: string, orderId: string): Promise<Order> {
  const order = await orders.findById(orderId);
  if (order?.supplyId !== supplyId) throw orderNotFound();
  return order;
}

export class ListSupplyOrders {
  constructor(
    private readonly supplies: SupplyRepository,
    private readonly orders: OrderRepository,
  ) {}

  async execute(supplyId: string): Promise<OrderSnapshot[]> {
    if (!(await this.supplies.findById(supplyId))) throw supplyNotFound();
    return (await this.orders.listBySupply(supplyId)).map((order) => order.toSnapshot());
  }
}

export class CreateOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(supplyId: string, input: OrderInput): Promise<OrderSnapshot> {
    const order = Order.create(input, { id: this.ids.next(), now: this.clock.now(), supplyId });
    await guarded(() => this.orders.save(order), saveErrors({ duplicate: 'El pedido ya existe.', reference: supplyNotFound }));
    return order.toSnapshot();
  }
}

export class UpdateOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly clock: Clock,
  ) {}

  async execute(supplyId: string, orderId: string, changes: Partial<OrderInput>): Promise<OrderSnapshot> {
    const updated = (await orderOf(this.orders, supplyId, orderId)).update(changes, this.clock.now());
    await this.orders.save(updated);
    return updated.toSnapshot();
  }
}

export class DeleteOrder {
  constructor(private readonly orders: OrderRepository) {}

  async execute(supplyId: string, orderId: string): Promise<void> {
    await this.orders.delete((await orderOf(this.orders, supplyId, orderId)).id);
  }
}

/** Borrar un insumo borra sus pedidos (`ON DELETE CASCADE`) */
export function buildSupplyUseCases(supplies: SupplyRepository, orders: OrderRepository, deps: UseCaseDeps) {
  return {
    supplies: {
      ...crudUseCases(
        {
          repository: supplies,
          create: Supply.create,
          update: (supply: Supply, changes: UpdateSupplyInput, now: Date) => supply.update(changes, now),
          notFound: supplyNotFound,
          saveErrors: saveErrors({
            duplicate: 'Ya existe un insumo con ese nombre.',
            reference: { supplierId: 'El proveedor no existe.' },
          }),
        },
        deps,
      ),
      states: new ListSupplyStates(),
    },
    orders: {
      list: new ListSupplyOrders(supplies, orders),
      create: new CreateOrder(orders, deps.ids, deps.clock),
      update: new UpdateOrder(orders, deps.clock),
      delete: new DeleteOrder(orders),
    },
  };
}
