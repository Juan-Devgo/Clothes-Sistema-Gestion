import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import toast from 'react-hot-toast';
import { InputField } from '@/components/form/fields';
import { ConfirmDelete, RecordForm } from '@/components/form/record-form';
import { BoxIcon, DeleteIcon, EditIcon } from '@/components/icons';
import { RowButton, buttonColumn } from '@/components/table/crud-table';
import { DataTable } from '@/components/table/data-table';
import { TableActionButton } from '@/components/table/table-action-button';
import { Modal } from '@/components/ui/modal';
import { useRecordForm } from '@/hooks/use-record-form';
import { suppliersApi } from '@/features/suppliers/api';
import { formatDate } from '@/lib/format';
import { formValues, numberOrUndefined } from '@/lib/form-data';
import { ordersApi, suppliesApi, type Order, type Supply } from './api';

const MESSAGES = { created: '¡Pedido registrado exitosamente!', updated: '¡Pedido actualizado exitosamente!' };

/** Un pedido cambia los conteos de insumos y proveedores */
function useRefreshOrders() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: suppliesApi.key });
    void queryClient.invalidateQueries({ queryKey: suppliersApi.key });
  };
}

interface OrderFormProps {
  supply: Supply;
  order: Order | null;
  onSaved: () => void;
  onCancel: () => void;
}

export function OrderForm({ supply, order, onSaved, onCancel }: OrderFormProps) {
  const refresh = useRefreshOrders();
  const form = useRecordForm(
    ordersApi(supply.id),
    {
      record: order,
      onSaved: () => {
        refresh();
        onSaved();
      },
    },
    MESSAGES,
  );

  return (
    <RecordForm
      {...form.props}
      icon={<BoxIcon className="size-8" />}
      submitLabel={order ? 'Guardar Cambios' : 'Registrar Pedido'}
      onSubmit={(element) => form.submit({ quantity: numberOrUndefined(formValues(element, ['quantity']).quantity) })}
      onCancel={onCancel}
    >
      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 md:col-span-2">
        <p className="text-sm text-gray-500">Insumo</p>
        <p className="truncate font-medium text-gray-900">{supply.name}</p>
      </div>
      <InputField
        label="Unidades del pedido"
        name="quantity"
        type="number"
        required
        wide
        min={1}
        step={1}
        defaultValue={order?.quantity}
        placeholder="0"
        errors={form.errors.quantity}
      />
    </RecordForm>
  );
}

type OrderModal = { kind: 'create' } | { kind: 'edit' | 'delete'; order: Order } | null;

const unitsOf = (order: Order) => `Pedido de ${order.quantity} unidades`;

/** Pedidos de un insumo: lista del más reciente al más antiguo, con crear, editar y eliminar */
export function OrdersModal({ supply, onClose }: { supply: Supply | null; onClose: () => void }) {
  const api = ordersApi(supply?.id ?? '');
  const orders = useQuery({ queryKey: api.key, queryFn: ({ signal }) => api.list(signal), enabled: supply !== null });
  const [modal, setModal] = useState<OrderModal>(null);
  const close = () => setModal(null);
  const refresh = useRefreshOrders();

  const remove = useMutation({
    mutationFn: api.remove,
    onSuccess: () => {
      toast.success('¡Pedido eliminado exitosamente!');
      close();
      refresh();
    },
  });

  const columns: ColumnDef<Order, any>[] = [
    { id: 'createdAt', accessorKey: 'createdAt', header: 'Fecha', cell: ({ row }) => formatDate(row.original.createdAt) },
    { id: 'quantity', accessorKey: 'quantity', header: 'Stock' },
    buttonColumn<Order>('edit', 'Editar', (order) => (
      <RowButton label={`Editar pedido de ${order.quantity} unidades`} color="bg-blue-500 hover:bg-blue-700" onClick={() => setModal({ kind: 'edit', order })}>
        <EditIcon />
      </RowButton>
    )),
    buttonColumn<Order>('delete', 'Eliminar', (order) => (
      <RowButton label={`Eliminar pedido de ${order.quantity} unidades`} color="bg-red-500 hover:bg-red-700" onClick={() => setModal({ kind: 'delete', order })}>
        <DeleteIcon />
      </RowButton>
    )),
  ];

  const editing = modal?.kind === 'edit' ? modal.order : null;
  const deleting = modal?.kind === 'delete' ? modal.order : null;

  return (
    <Modal isOpen={supply !== null} onClose={onClose} title={supply ? `Pedidos de ${supply.name}` : 'Pedidos'} size="lg">
      {supply && (
        <>
          <DataTable
            columns={columns}
            data={orders.data ?? []}
            getRowId={(order) => order.id}
            isLoading={orders.isPending}
            emptyMessage="No hay pedidos registrados para este insumo."
            actions={<TableActionButton variant="create" onClick={() => setModal({ kind: 'create' })} />}
          />
          <Modal isOpen={modal?.kind === 'create'} onClose={close} title="Nuevo Pedido">
            <OrderForm supply={supply} order={null} onSaved={close} onCancel={close} />
          </Modal>
          <Modal isOpen={editing !== null} onClose={close} title="Edición Pedido">
            {editing && <OrderForm supply={supply} order={editing} onSaved={close} onCancel={close} />}
          </Modal>
          <Modal isOpen={deleting !== null} onClose={close} title="Eliminar Pedido">
            {deleting && (
              <ConfirmDelete name={unitsOf(deleting)} isPending={remove.isPending} onConfirm={() => remove.mutate(deleting.id)} onCancel={close} />
            )}
          </Modal>
        </>
      )}
    </Modal>
  );
}
