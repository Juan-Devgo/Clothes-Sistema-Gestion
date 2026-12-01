import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { dataOf, resourceApi } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';

export interface Supplier {
  id: string;
  name: string;
  /** E.164: `+573001234567` */
  phone: string | null;
  email: string | null;
  offeredProducts: string;
  locationId: string | null;
  location: { id: string; name: string; label: string } | null;
  /** Pedidos de todos sus insumos */
  ordersCount: number;
  createdAt: string;
}

/** Vacíos: el backend los guarda como `null` */
export interface SupplierInput {
  name: string;
  phone: string;
  email: string;
  offeredProducts: string;
  locationId: string;
}

export const suppliersApi = resourceApi<Supplier, SupplierInput>('/suppliers');

/** Id y nombre de todos, para el selector de los insumos */
export const supplierOptionsQuery = queryOptions({
  queryKey: [...suppliersApi.key, 'options'],
  queryFn: ({ signal }) => api.get<DataResponse<{ id: string; name: string }[]>>('/suppliers/options', { signal }).then(dataOf),
});
