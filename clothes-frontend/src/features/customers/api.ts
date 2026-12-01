import type { AccountState } from '@/features/accounts/api';
import type { Event } from '@/features/events/api';
import { api } from '@/lib/api/client';
import { dataOf, resourceApi } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';
import type { ExcelSpec } from '@/lib/excel';

export interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  /** E.164, único */
  phone: string;
  email: string | null;
  /** `YYYY-MM-DD` */
  birthdate: string | null;
  tastes: string | null;
  account: { id: string; state: AccountState } | null;
  createdAt: string;
}

export interface CustomerInput {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthdate: string;
  tastes: string;
}

export const customersApi = resourceApi<Customer, CustomerInput>('/customers');

export const fullName = (customer: Pick<Customer, 'firstName' | 'lastName'>) => `${customer.firstName} ${customer.lastName}`;

/** Mismas columnas que la plantilla `clientes.xlsx` de la app anterior */
export const CUSTOMERS_EXCEL: ExcelSpec<Customer> = {
  entity: 'Cliente',
  plural: 'clientes',
  columns: [
    { header: 'Nombre', key: 'firstName' },
    { header: 'Apellido', key: 'lastName' },
    { header: 'Teléfono', key: 'phone', width: 18 },
    { header: 'Fecha de Nacimiento', key: 'birthdate' },
    { header: 'Correo', key: 'email', width: 28 },
    { header: 'Gustos', key: 'tastes', width: 40 },
  ],
};

const eventsPath = (customerId: string) => `/customers/${encodeURIComponent(customerId)}/events`;

/** Eventos a los que asistió el cliente */
export const customerEventsApi = (customerId: string) => ({
  key: [...customersApi.key, customerId, 'events'] as const,
  list: (signal?: AbortSignal) => api.get<DataResponse<Event[]>>(eventsPath(customerId), { signal }).then(dataOf),
  link: (eventIds: readonly string[]) =>
    api.post<DataResponse<{ linked: number }>>(eventsPath(customerId), { eventIds }).then(dataOf),
  unlink: (eventId: string) => api.delete(`${eventsPath(customerId)}/${encodeURIComponent(eventId)}`),
});
