import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { FormAlert, FormButtons, submitWith } from '@/components/form/record-form';
import { DeleteIcon, WarningIcon } from '@/components/icons';
import { Truncated } from '@/components/table/cells';
import { RowButton, buttonColumn } from '@/components/table/crud-table';
import { DataTable, type SearchField } from '@/components/table/data-table';
import { RecordPicker } from '@/components/table/record-picker';
import { TableActionButton } from '@/components/table/table-action-button';
import { Modal } from '@/components/ui/modal';
import { eventsApi, type Event } from '@/features/events/api';
import { formatDate } from '@/lib/format';
import { errorMessage } from '@/lib/query-client';
import { customerEventsApi, fullName, type Customer } from './api';

const eventColumns: ColumnDef<Event, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Evento', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-40" /> },
  {
    id: 'description',
    header: 'Descripción',
    enableSorting: false,
    meta: { hideBelow: 'md' },
    cell: ({ row }) => <Truncated text={row.original.description} width="max-w-56" />,
  },
  { id: 'validFrom', accessorKey: 'validFrom', header: 'Fecha Inicio', cell: ({ row }) => formatDate(row.original.validFrom) },
  { id: 'validTo', accessorKey: 'validTo', header: 'Fecha Fin', cell: ({ row }) => formatDate(row.original.validTo) },
];

const pickerSearch: SearchField<Event>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'description', label: 'Descripción' },
];

function UnlinkConfirm({ customer, event, onDone }: { customer: Customer; event: Event; onDone: (unlinked: boolean) => void }) {
  const unlink = useMutation({
    mutationFn: () => customerEventsApi(customer.id).unlink(event.id),
    meta: { silentError: true },
    onSuccess: () => {
      toast.success('Evento desvinculado exitosamente.');
      onDone(true);
    },
  });
  return (
    <form
      className="flex flex-col items-center text-center"
      onSubmit={submitWith(() => unlink.mutate())}
    >
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-red-100">
        <WarningIcon />
      </div>
      <h3 className="mb-2 text-lg font-semibold text-gray-900">Confirmar desvinculación</h3>
      <p className="mb-4 text-gray-500">
        ¿Deseas desvincular a {fullName(customer)} de este evento? El evento no se elimina; solo deja de estar asociado a este
        cliente.
      </p>
      <div className="mb-6 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
        <p className="text-sm text-gray-500">Evento seleccionado</p>
        <p className="truncate font-medium text-gray-900">{event.name}</p>
      </div>
      <FormAlert message={unlink.error ? errorMessage(unlink.error) : undefined} />
      <FormButtons
        isPending={unlink.isPending}
        submitLabel="Desvincular"
        pendingLabel="Desvinculando..."
        color="bg-red-600 hover:bg-red-700"
        icon={<DeleteIcon />}
        onCancel={() => onDone(false)}
      />
    </form>
  );
}

/** Pestaña Eventos de la cuenta: los eventos del cliente, vincular y desvincular */
export function CustomerEventsTab({ customer }: { customer: Customer }) {
  const queryClient = useQueryClient();
  const customerEvents = customerEventsApi(customer.id);
  const events = useQuery({ queryKey: customerEvents.key, queryFn: ({ signal }) => customerEvents.list(signal) });
  const [picking, setPicking] = useState(false);
  const [unlinking, setUnlinking] = useState<Event | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: customerEvents.key }),
      // Cambia el número de participantes de la tabla de eventos
      queryClient.invalidateQueries({ queryKey: eventsApi.key }),
    ]);

  const link = useMutation({
    mutationFn: (rows: Event[]) => customerEvents.link(rows.map((row) => row.id)),
    onSuccess: ({ linked }) => {
      toast.success(`${linked} evento(s) vinculado(s) exitosamente.`);
      setPicking(false);
      void refresh();
    },
  });

  const linkedIds = useMemo(() => new Set((events.data ?? []).map((event) => event.id)), [events.data]);
  const columns = useMemo<ColumnDef<Event, any>[]>(
    () => [
      ...eventColumns,
      {
        id: 'customersCount',
        header: 'Participantes',
        enableSorting: false,
        meta: { className: 'text-center' },
        cell: ({ row }) => row.original.customersCount,
      },
      buttonColumn<Event>('unlink', 'Desvincular', (row) => (
        <RowButton label={`Desvincular a ${fullName(customer)} de ${row.name}`} color="bg-red-500 hover:bg-red-700" onClick={() => setUnlinking(row)}>
          <DeleteIcon />
        </RowButton>
      )),
    ],
    [customer],
  );

  return (
    <>
      <DataTable
        columns={columns}
        data={events.data ?? []}
        getRowId={(row) => row.id}
        isLoading={events.isPending}
        emptyMessage="No hay eventos registrados para este cliente."
        actions={<TableActionButton variant="create" label="Vincular eventos" onClick={() => setPicking(true)} />}
      />
      <RecordPicker
        isOpen={picking}
        onClose={() => setPicking(false)}
        title="Seleccionar Eventos"
        source={{ queryKey: [...eventsApi.key, 'picker'], fetchPage: eventsApi.list }}
        columns={eventColumns}
        searchFields={pickerSearch}
        rowName={(row) => row.name}
        disabledIds={linkedIds}
        confirmLabel={(count) => `Vincular ${count} eventos`}
        isPending={link.isPending}
        onConfirm={(rows) => link.mutate(rows)}
      />
      <Modal isOpen={unlinking !== null} onClose={() => setUnlinking(null)} title="Desvincular Evento">
        {unlinking && (
          <UnlinkConfirm
            customer={customer}
            event={unlinking}
            onDone={(unlinked) => {
              setUnlinking(null);
              if (unlinked) void refresh();
            }}
          />
        )}
      </Modal>
    </>
  );
}
