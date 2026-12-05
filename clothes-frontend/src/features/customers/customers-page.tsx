import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { LinkIcon, PersonIcon } from '@/components/icons';
import { Dash, StateBadge, Truncated } from '@/components/table/cells';
import { CrudTable, RowButton, buttonColumn } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { ACCOUNT_STATE_COLORS, ACCOUNT_STATES } from '@/features/accounts/api';
import { AccountModal } from '@/features/accounts/account-modal';
import { PageHeader } from '@/pages/status-pages';
import { CUSTOMERS_EXCEL, customersApi, fullName, type Customer } from './api';
import { CustomerForm } from './customer-form';

/** `15 de marzo`: el año no importa para el cumpleaños */
function birthday(value: string | null): string {
  if (!value) return 'No proporcionado';
  return new Date(`${value}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
}

const columns: ColumnDef<Customer, any>[] = [
  { id: 'firstName', accessorKey: 'firstName', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.firstName} width="max-w-40" /> },
  { id: 'lastName', accessorKey: 'lastName', header: 'Apellido', cell: ({ row }) => <Truncated text={row.original.lastName} width="max-w-40" /> },
  { id: 'phone', header: 'Teléfono', enableSorting: false, cell: ({ row }) => row.original.phone },
  {
    id: 'accountState',
    header: 'Estado de cuenta',
    enableSorting: false,
    meta: { className: 'text-center' },
    cell: ({ row }) => {
      const state = row.original.account?.state;
      if (!state) return <Dash />;
      return <StateBadge code={state} label={ACCOUNT_STATES[state].label} colors={ACCOUNT_STATE_COLORS} />;
    },
  },
  {
    id: 'birthdate',
    accessorKey: 'birthdate',
    header: 'Cumpleaños',
    meta: { hideBelow: 'md' },
    cell: ({ row }) => birthday(row.original.birthdate),
  },
];

const searchFields: SearchField<Customer>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'phone', label: 'Teléfono' },
  { id: 'email', label: 'Email' },
];

export function CustomersPage() {
  const [accountOf, setAccountOf] = useState<Customer | null>(null);

  const rowActions = useMemo<ColumnDef<Customer, any>[]>(
    () => [
      buttonColumn<Customer>('account', 'Cuenta', (row) =>
        row.account ? (
          <RowButton label={`Ver cuenta de ${fullName(row)}`} color="bg-gray-500 hover:bg-gray-700" onClick={() => setAccountOf(row)}>
            <LinkIcon />
          </RowButton>
        ) : (
          <span className="text-gray-500">No asignada</span>
        ),
      ),
    ],
    [],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Clientes" icon={<PersonIcon className="size-6 text-pink-600 sm:size-8" />} />
      <CrudTable
        resource={customersApi}
        noun="Cliente"
        columns={columns}
        searchFields={searchFields}
        rowName={fullName}
        emptyMessage="No hay clientes registrados."
        deletedMessage="¡Cliente eliminado exitosamente!"
        deleteWarning={() => 'También se eliminará su cuenta.'}
        rowActions={rowActions}
        onRowClick={(row) => {
          if (row.account) setAccountOf(row);
        }}
        bulk={{
          plural: 'clientes',
          edit: true,
          delete: true,
          excel: CUSTOMERS_EXCEL,
          upload: true,
          deleteWarning: () => 'También se eliminarán sus cuentas. No se puede eliminar un cliente con ventas.',
        }}
        Form={CustomerForm}
      />
      <AccountModal customer={accountOf} onClose={() => setAccountOf(null)} />
    </section>
  );
}
