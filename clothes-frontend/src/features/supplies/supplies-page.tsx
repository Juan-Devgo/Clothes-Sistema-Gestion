import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { AddIcon, BoxIcon, LinkIcon } from '@/components/icons';
import { StateBadge, Truncated, orDash } from '@/components/table/cells';
import { CrudTable, RowButton, buttonColumn } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { Modal } from '@/components/ui/modal';
import { STOCK_STATE_COLORS } from '@/lib/stock-states';
import { PageHeader } from '@/pages/status-pages';
import { suppliesApi, supplyStatesQuery, type Supply } from './api';
import { OrderForm, OrdersModal } from './orders-modal';
import { SupplyForm } from './supply-form';

const searchFields: SearchField<Supply>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'supplier', label: 'Proveedor' },
];

export function SuppliesPage() {
  const states = useQuery(supplyStatesQuery);
  const [ordersOf, setOrdersOf] = useState<Supply | null>(null);
  const [registerFor, setRegisterFor] = useState<Supply | null>(null);
  const closeRegister = () => setRegisterFor(null);

  const columns = useMemo<ColumnDef<Supply, any>[]>(() => {
    const labelOf = (code: string) => states.data?.find((state) => state.code === code)?.label ?? 'Sin estado';
    return [
      { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
      { id: 'stock', accessorKey: 'stock', header: 'Stock', meta: { className: 'text-center' } },
      {
        id: 'state',
        accessorKey: 'state',
        header: 'Estado',
        meta: { className: 'text-center' },
        cell: ({ row }) => <StateBadge code={row.original.state} label={labelOf(row.original.state)} colors={STOCK_STATE_COLORS} />,
      },
      {
        id: 'supplier',
        header: 'Proveedor',
        enableSorting: false,
        cell: ({ row }) => <Truncated text={orDash(row.original.supplier?.name)} width="max-w-48" />,
      },
      { id: 'ordersCount', accessorKey: 'ordersCount', header: 'Número de Pedidos', meta: { className: 'text-center' } },
    ];
  }, [states.data]);

  const rowActions = useMemo<ColumnDef<Supply, any>[]>(
    () => [
      buttonColumn<Supply>('registerOrder', 'Registrar Pedido', (row) => (
        <RowButton label={`Registrar pedido del insumo ${row.name}`} color="bg-green-600 hover:bg-green-700" onClick={() => setRegisterFor(row)}>
          <AddIcon />
        </RowButton>
      )),
      buttonColumn<Supply>('orders', 'Pedidos', (row) => (
        <RowButton label={`Ver pedidos del insumo ${row.name}`} color="bg-gray-500 hover:bg-gray-700" onClick={() => setOrdersOf(row)}>
          <LinkIcon />
        </RowButton>
      )),
    ],
    [],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Insumos" icon={<BoxIcon className="size-6 text-violet-600 sm:size-8" />} />
      <CrudTable
        resource={suppliesApi}
        noun="Insumo"
        columns={columns}
        rowActions={rowActions}
        searchFields={searchFields}
        rowName={(row) => row.name}
        emptyMessage="No hay insumos registrados."
        deletedMessage="¡Insumo eliminado exitosamente!"
        deleteWarning={(row) => (row.ordersCount > 0 ? `También se eliminarán sus ${row.ordersCount} pedidos.` : undefined)}
        Form={SupplyForm}
      />
      <Modal isOpen={registerFor !== null} onClose={closeRegister} title="Registrar Pedido">
        {registerFor && <OrderForm supply={registerFor} order={null} onSaved={closeRegister} onCancel={closeRegister} />}
      </Modal>
      <OrdersModal supply={ordersOf} onClose={() => setOrdersOf(null)} />
    </section>
  );
}
