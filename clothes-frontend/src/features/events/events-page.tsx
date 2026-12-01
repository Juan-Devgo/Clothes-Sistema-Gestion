import type { ColumnDef } from '@tanstack/react-table';
import { CalendarIcon } from '@/components/icons';
import { Truncated } from '@/components/table/cells';
import { CrudTable } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { formatDate } from '@/lib/format';
import { PageHeader } from '@/pages/status-pages';
import { EVENTS_EXCEL, eventsApi, type Event } from './api';
import { EventForm } from './event-form';

const columns: ColumnDef<Event, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
  {
    id: 'description',
    header: 'Descripción',
    enableSorting: false,
    meta: { hideBelow: 'md' },
    cell: ({ row }) => <Truncated text={row.original.description} width="max-w-72" />,
  },
  { id: 'validFrom', accessorKey: 'validFrom', header: 'Fecha Inicio', cell: ({ row }) => formatDate(row.original.validFrom) },
  { id: 'validTo', accessorKey: 'validTo', header: 'Fecha Fin', cell: ({ row }) => formatDate(row.original.validTo) },
  {
    id: 'customersCount',
    header: 'Participantes',
    enableSorting: false,
    meta: { className: 'text-center' },
    cell: ({ row }) => row.original.customersCount,
  },
];

const searchFields: SearchField<Event>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'description', label: 'Descripción' },
];

const LINKS_WARNING = 'Se eliminarán sus vínculos con clientes y productos.';

export function EventsPage() {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Eventos" icon={<CalendarIcon className="size-6 text-rose-600 sm:size-8" />} />
      <CrudTable
        resource={eventsApi}
        noun="Evento"
        columns={columns}
        searchFields={searchFields}
        rowName={(row) => row.name}
        emptyMessage="No hay eventos registrados."
        deletedMessage="Evento eliminado exitosamente."
        deleteWarning={(row) => (row.customersCount + row.productsCount > 0 ? LINKS_WARNING : undefined)}
        bulk={{ plural: 'eventos', edit: true, delete: true, excel: EVENTS_EXCEL, deleteWarning: () => LINKS_WARNING }}
        Form={EventForm}
      />
    </section>
  );
}
