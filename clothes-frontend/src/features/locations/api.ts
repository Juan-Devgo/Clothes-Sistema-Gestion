import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import { dataOf } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';

export interface Location {
  id: string;
  /** Código corto: `AXM` */
  name: string;
  /** `Armenia, Quindío` */
  label: string;
  description: string | null;
}

export interface LocationInput {
  name: string;
  label: string;
  description: string;
}

/** Todas las ubicaciones, por nombre: para los selectores */
export const locationsQuery = queryOptions({
  queryKey: ['locations'],
  queryFn: ({ signal }) => api.get<DataResponse<Location[]>>('/locations', { signal }).then(dataOf),
});

export const locationsApi = {
  create: (body: LocationInput) => api.post<DataResponse<Location>>('/locations', body).then(dataOf),
  update: (id: string, body: Partial<LocationInput>) =>
    api.patch<DataResponse<Location>>(`/locations/${encodeURIComponent(id)}`, body).then(dataOf),
};
