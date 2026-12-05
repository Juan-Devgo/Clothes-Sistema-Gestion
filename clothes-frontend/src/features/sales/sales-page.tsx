import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { CartIcon, DescriptionIcon } from '@/components/icons';
import { StateBadge, Truncated } from '@/components/table/cells';
import { buttonColumn, CrudTable, RowButton } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { accountsKey } from '@/features/accounts/api';
import { customersApi, fullName } from '@/features/customers/api';
import { productsApi } from '@/features/products/api';
import type { CatalogEntry } from '@/lib/api/catalog';
import { formatDate, formatMoney } from '@/lib/format';
import { PageHeader } from '@/pages/status-pages';
import {
  labelOf,
  methodLabel,
  PAYMENT_METHOD_COLORS,
  paymentMethodsQuery,
  SALE_STATE_COLORS,
  saleName,
  saleStatesQuery,
  salesApi,
  salesExcel,
  type Sale,
} from './api';
import { SaleDetailsModal } from './sale-details';
import { SaleForm } from './sale-form';

const COP = (minor: number) => formatMoney(minor, 'COP');
const rowName = (sale: Sale) => saleName(sale, COP);

const PAYMENTS_WARNING = 'Se eliminarán los pagos asociados';

function salesColumns(methods?: readonly CatalogEntry[], states?: readonly CatalogEntry[]): ColumnDef<Sale, any>[] {
  return [
    {
      id: 'customer',
      header: 'Cliente',
      enableSorting: false,
      cell: ({ row }) => <Truncated text={fullName(row.original.customer)} width="max-w-44" />,
    },
    {
      id: 'totalMinor',
      accessorKey: 'totalMinor',
      header: 'Monto',
      meta: { className: 'text-center' },
      cell: ({ row }) => <span className="font-medium tabular-nums">{COP(row.original.totalMinor)}</span>,
    },
    {
      id: 'method',
      accessorKey: 'method',
      header: 'Método',
      meta: { className: 'text-center', hideBelow: 'md' },
      cell: ({ row }) => (
        <StateBadge
          code={row.original.method ?? ''}
          label={methodLabel(methods, row.original.method)}
          colors={PAYMENT_METHOD_COLORS}
        />
      ),
    },
    {
      id: 'state',
      accessorKey: 'state',
      header: 'Estado',
      meta: { className: 'text-center' },
      cell: ({ row }) => (
        <StateBadge code={row.original.state} label={labelOf(states, row.original.state)} colors={SALE_STATE_COLORS} />
      ),
    },
    {
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: 'Fecha',
      meta: { className: 'text-center', hideBelow: 'md' },
      cell: ({ row }) => formatDate(row.original.createdAt),
    },
  ];
}

const searchFields: SearchField<Sale>[] = [
  { id: 'customer', label: 'Cliente' },
  { id: 'description', label: 'Descripción' },
];

/** Una venta mueve el stock, la cuenta del cliente y su estado */
const REFRESH_KEYS = [accountsKey, customersApi.key, productsApi.key];

export function SalesPage() {
  const methods = useQuery(paymentMethodsQuery);
  const states = useQuery(saleStatesQuery);
  const [details, setDetails] = useState<Sale | null>(null);

  const columns = useMemo(() => salesColumns(methods.data, states.data), [methods.data, states.data]);
  const excel = useMemo(() => salesExcel(methods.data ?? [], states.data ?? []), [methods.data, states.data]);
  const rowActions = useMemo<ColumnDef<Sale, any>[]>(
    () => [
      buttonColumn<Sale>('details', 'Detalles', (row) => (
        <RowButton label={`Ver detalles de venta ${rowName(row)}`} color="bg-gray-500 hover:bg-gray-700" onClick={() => setDetails(row)}>
          <DescriptionIcon className="size-5" />
        </RowButton>
      )),
    ],
    [],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Ventas" icon={<CartIcon className="size-6 text-blue-600 sm:size-8" />} />
      <CrudTable
        resource={salesApi}
        noun="Venta"
        newLabel="Nueva"
        columns={columns}
        searchFields={searchFields}
        rowName={rowName}
        emptyMessage="No hay ventas registradas."
        deletedMessage="¡Venta eliminada exitosamente!"
        deleteWarning={(row) => (row.paymentsCount > 0 ? `${PAYMENTS_WARNING} (${row.paymentsCount}).` : undefined)}
        rowActions={rowActions}
        onRowClick={setDetails}
        refreshKeys={REFRESH_KEYS}
        modalSize="2xl"
        bulk={{
          plural: 'ventas',
          feminine: true,
          delete: true,
          excel,
          deleteWarning: (rows) => (rows.some((row) => row.paymentsCount > 0) ? `${PAYMENTS_WARNING} a estas ventas.` : undefined),
        }}
        Form={SaleForm}
      />
      <SaleDetailsModal sale={details} onClose={() => setDetails(null)} />
    </section>
  );
}
