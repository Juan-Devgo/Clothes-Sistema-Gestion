import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { DescriptionIcon } from '@/components/icons';
import { StateBadge } from '@/components/table/cells';
import { buttonColumn, RowButton } from '@/components/table/crud-table';
import { DataTable } from '@/components/table/data-table';
import { TableActionButton } from '@/components/table/table-action-button';
import { Modal } from '@/components/ui/modal';
import { fullName, type Customer } from '@/features/customers/api';
import { labelOf, paymentMethodsQuery, SALE_STATE_COLORS, saleStatesQuery, type Sale } from '@/features/sales/api';
import { MethodBadge } from '@/features/sales/method-badge';
import { SaleDetailsModal } from '@/features/sales/sale-details';
import { SaleForm } from '@/features/sales/sale-form';
import { formatDate, formatMoney } from '@/lib/format';
import { accountApi, type Account } from './api';
import { useAccountRefresh } from './use-account-refresh';

const COP = (minor: number) => formatMoney(minor, 'COP');

/** Pestaña Compras: las ventas del cliente con lo que queda por pagar de cada una */
export function PurchasesTab({ customer, account }: { customer: Customer; account: Account }) {
  const sales = useQuery(accountApi.salesQuery(customer.id));
  const methods = useQuery(paymentMethodsQuery);
  const states = useQuery(saleStatesQuery);
  const refresh = useAccountRefresh();
  const [details, setDetails] = useState<Sale | null>(null);
  const [creating, setCreating] = useState(false);

  const columns = useMemo<ColumnDef<Sale, any>[]>(() => {
    const pending = (sale: Sale) => account.buckets.find((bucket) => bucket.saleId === sale.id)?.balance ?? 0;
    return [
      { id: 'createdAt', accessorKey: 'createdAt', header: 'Fecha', cell: ({ row }) => formatDate(row.original.createdAt) },
      { id: 'totalMinor', accessorKey: 'totalMinor', header: 'Monto Total', cell: ({ row }) => <span className="tabular-nums">{COP(row.original.totalMinor)}</span> },
      {
        id: 'method',
        accessorKey: 'method',
        header: 'Método',
        meta: { className: 'text-center', hideBelow: 'md' },
        cell: ({ row }) => <MethodBadge methods={methods.data} code={row.original.method} />,
      },
      {
        id: 'state',
        accessorKey: 'state',
        header: 'Estado',
        meta: { className: 'text-center' },
        cell: ({ row }) => <StateBadge code={row.original.state} label={labelOf(states.data, row.original.state)} colors={SALE_STATE_COLORS} />,
      },
      {
        id: 'pending',
        header: 'Pendiente',
        enableSorting: false,
        cell: ({ row }) => {
          const owed = pending(row.original);
          return <span className={`tabular-nums ${owed > 0 ? 'font-semibold text-red-700' : 'text-gray-500'}`}>{COP(owed)}</span>;
        },
      },
      { id: 'productsCount', header: 'Productos', enableSorting: false, meta: { className: 'text-center' }, cell: ({ row }) => row.original.productsCount },
      buttonColumn<Sale>('details', 'Detalles', (row) => (
        <RowButton label={`Ver detalles de la compra del ${formatDate(row.createdAt)}`} color="bg-gray-500 hover:bg-gray-700" onClick={() => setDetails(row)}>
          <DescriptionIcon className="size-5" />
        </RowButton>
      )),
    ];
  }, [account.buckets, methods.data, states.data]);

  return (
    <>
      <DataTable
        columns={columns}
        data={sales.data ?? []}
        getRowId={(row) => row.id}
        isLoading={sales.isPending}
        emptyMessage="No hay compras registradas para este cliente."
        actions={<TableActionButton variant="create" label="Nueva Compra" onClick={() => setCreating(true)} />}
      />
      <SaleDetailsModal sale={details} onClose={() => setDetails(null)} />
      <Modal isOpen={creating} onClose={() => setCreating(false)} title="Nueva Compra" size="2xl">
        {creating && (
          <SaleForm
            record={null}
            customer={{ id: customer.id, name: fullName(customer) }}
            onSaved={() => {
              setCreating(false);
              void refresh();
            }}
            onCancel={() => setCreating(false)}
          />
        )}
      </Modal>
    </>
  );
}
