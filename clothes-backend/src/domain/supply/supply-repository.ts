import type { ListQueryOf } from '@/domain/shared/list-query';
import type { CrudRepository } from '@/domain/shared/repository';
import type { Order } from './order';
import type { Supply, SUPPLY_LIST, SupplyView } from './supply';

export type SupplyRepository = CrudRepository<Supply, SupplyView, ListQueryOf<typeof SUPPLY_LIST>>;

export interface OrderRepository {
  /** @throws ForeignKeyError si el insumo no existe */
  save(order: Order): Promise<void>;
  findById(id: string): Promise<Order | null>;
  /** Pedidos del insumo, del más reciente al más antiguo */
  listBySupply(supplyId: string): Promise<Order[]>;
  delete(id: string): Promise<boolean>;
}
