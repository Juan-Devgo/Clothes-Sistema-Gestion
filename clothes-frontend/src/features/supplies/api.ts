import { api } from '@/lib/api/client';
import { catalogQuery } from '@/lib/api/catalog';
import { dataOf, resourceApi } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';

export type SupplyState = 'STOCK' | 'NO_STOCK' | 'RETIRED';

export interface Supply {
  id: string;
  name: string;
  stock: number;
  state: SupplyState;
  supplierId: string | null;
  supplier: { id: string; name: string } | null;
  ordersCount: number;
  createdAt: string;
}

export interface SupplyInput {
  name: string;
  stock?: number;
  state: string;
  supplierId: string;
}

/** Pedido de un insumo; registrarlo no cambia el stock */
export interface Order {
  id: string;
  supplyId: string;
  quantity: number;
  createdAt: string;
}

export interface OrderInput {
  quantity?: number;
}

export const suppliesApi = resourceApi<Supply, SupplyInput>('/supplies');

export const supplyStatesQuery = catalogQuery('/supplies/states');

/** Pedidos del insumo, como recurso anidado (`/supplies/:id/orders`) */
export function ordersApi(supplyId: string) {
  const base = `/supplies/${encodeURIComponent(supplyId)}/orders`;
  return {
    key: [...suppliesApi.key, supplyId, 'orders'] as const,
    list: (signal?: AbortSignal) => api.get<DataResponse<Order[]>>(base, { signal }).then(dataOf),
    create: (body: OrderInput) => api.post<DataResponse<Order>>(base, body).then(dataOf),
    update: (id: string, body: OrderInput) => api.patch<DataResponse<Order>>(`${base}/${encodeURIComponent(id)}`, body).then(dataOf),
    remove: (id: string) => api.delete(`${base}/${encodeURIComponent(id)}`),
  };
}

