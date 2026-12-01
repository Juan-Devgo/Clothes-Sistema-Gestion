import { resourceApi } from '@/lib/api/resource';
import type { ExcelSpec } from '@/lib/excel';

export interface Event {
  id: string;
  name: string;
  description: string;
  /** `YYYY-MM-DD`; los eventos migrados pueden no tenerla */
  validFrom: string | null;
  validTo: string | null;
  customersCount: number;
  productsCount: number;
  createdAt: string;
}

export interface EventInput {
  name: string;
  description: string;
  validFrom: string;
  validTo: string;
}

export const eventsApi = resourceApi<Event, EventInput>('/events');

/** Mismas columnas que la descarga de eventos de la app anterior */
export const EVENTS_EXCEL: ExcelSpec<Pick<Event, 'name' | 'description' | 'validFrom' | 'validTo'>> = {
  entity: 'Evento',
  plural: 'eventos',
  columns: [
    { header: 'Nombre', key: 'name', width: 28 },
    { header: 'Descripción', key: 'description', width: 48 },
    { header: 'Fecha Inicio', key: 'validFrom' },
    { header: 'Fecha Fin', key: 'validTo' },
  ],
};
