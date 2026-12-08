import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ConfirmDelete } from '@/components/form/record-form';
import { CheckedIcon, DeleteIcon } from '@/components/icons';
import { StateBadge, Truncated } from '@/components/table/cells';
import { buttonColumn, RowButton } from '@/components/table/crud-table';
import { DataTable } from '@/components/table/data-table';
import { TableActionButton } from '@/components/table/table-action-button';
import { Modal } from '@/components/ui/modal';
import type { Customer } from '@/features/customers/api';
import { labelOf, SALE_STATE_COLORS, saleStatesQuery, type SaleDetail } from '@/features/sales/api';
import { formatDate, formatMoney } from '@/lib/format';
import { AddProductsForm } from './add-products-form';
import { accountApi, type Account } from './api';
import { PayUnitsModal } from './pay-units-modal';
import { useAccountRefresh } from './use-account-refresh';

const COP = (minor: number) => formatMoney(minor, 'COP');

type Acting = { kind: 'pay' | 'delete'; detail: SaleDetail } | { kind: 'add' } | null;

/** Pestaña Productos: lo fiado a la cuenta, cuánto se pagó de cada uno y cargar más */
export function ProductsTab({ customer, account }: { customer: Customer; account: Account }) {
  const details = useQuery(accountApi.productsQuery(account.id));
  const sales = useQuery(accountApi.salesQuery(customer.id));
  const states = useQuery(saleStatesQuery);
  const refresh = useAccountRefresh();
  const [acting, setActing] = useState<Acting>(null);
  const close = () => setActing(null);
  const done = (saved: boolean) => {
    close();
    if (saved) void refresh();
  };

  const remove = useMutation({
    mutationFn: (detail: SaleDetail) => accountApi.removeDetail(detail.id),
    onSuccess: () => {
      toast.success('¡Producto eliminado exitosamente!');
      done(true);
    },
  });

  const availableOf = (detail: SaleDetail) => account.buckets.find((bucket) => bucket.saleId === detail.saleId)?.available ?? 0;
  const openSales = (sales.data ?? []).filter((sale) => sale.state !== 'PAID');

  const columns = useMemo<ColumnDef<SaleDetail, any>[]>(
    () => [
      { id: 'productName', accessorKey: 'productName', header: 'Producto', cell: ({ row }) => <Truncated text={row.original.productName} width="max-w-40" /> },
      { id: 'quantity', accessorKey: 'quantity', header: 'Cantidad', meta: { className: 'text-center' } },
      {
        id: 'subtotal',
        header: 'Subtotal',
        enableSorting: false,
        cell: ({ row }) => <span className="tabular-nums">{COP(row.original.unitPriceMinor * row.original.quantity)}</span>,
      },
      {
        id: 'state',
        accessorKey: 'state',
        header: 'Estado',
        meta: { className: 'text-center' },
        cell: ({ row }) => <StateBadge code={row.original.state} label={labelOf(states.data, row.original.state)} colors={SALE_STATE_COLORS} />,
      },
      {
        id: 'paid',
        header: 'Pagado',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="tabular-nums">{`${row.original.paidQuantity} / ${row.original.quantity}`}</span>
            <RowButton
              label={`Pagar unidades de ${row.original.productName}`}
              color="bg-green-600 hover:bg-green-700"
              onClick={() => setActing({ kind: 'pay', detail: row.original })}
            >
              <CheckedIcon className="size-4" />
            </RowButton>
          </div>
        ),
      },
      { id: 'createdAt', accessorKey: 'createdAt', header: 'Agregado', meta: { hideBelow: 'md' }, cell: ({ row }) => formatDate(row.original.createdAt) },
      buttonColumn<SaleDetail>('delete', 'Eliminar', (row) => (
        <RowButton label={`Eliminar ${row.productName} de la cuenta`} color="bg-red-500 hover:bg-red-700" onClick={() => setActing({ kind: 'delete', detail: row })}>
          <DeleteIcon className="size-5" />
        </RowButton>
      )),
    ],
    [states.data],
  );

  const paying = acting?.kind === 'pay' ? acting.detail : null;
  return (
    <>
      <DataTable
        columns={columns}
        data={details.data ?? []}
        getRowId={(row) => row.id}
        isLoading={details.isPending}
        emptyMessage="No hay productos asociados a esta cuenta."
        actions={
          <TableActionButton
            variant="create"
            label="Agregar Producto"
            disabledReason={sales.isPending || openSales.length > 0 ? undefined : 'El cliente no tiene compras abiertas.'}
            onClick={() => setActing({ kind: 'add' })}
          />
        }
      />
      <PayUnitsModal detail={paying} available={paying ? availableOf(paying) : 0} onDone={done} />
      <Modal isOpen={acting?.kind === 'delete'} onClose={close} title="Eliminación Detalle Producto">
        {acting?.kind === 'delete' && (
          <ConfirmDelete
            name={`${acting.detail.productName} × ${acting.detail.quantity}`}
            label="Producto seleccionado"
            isPending={remove.isPending}
            onConfirm={() => remove.mutate(acting.detail)}
            onCancel={close}
          />
        )}
      </Modal>
      <Modal isOpen={acting?.kind === 'add'} onClose={close} title="Nuevo Producto" size="2xl">
        {acting?.kind === 'add' && <AddProductsForm account={account} sales={openSales} onDone={done} />}
      </Modal>
    </>
  );
}
