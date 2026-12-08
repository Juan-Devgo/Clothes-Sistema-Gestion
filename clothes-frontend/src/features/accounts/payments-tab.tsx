import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { InputField, SelectField } from '@/components/form/fields';
import { ConfirmDelete, RecordForm } from '@/components/form/record-form';
import { DeleteIcon, DollarIcon, EditIcon } from '@/components/icons';
import { StateBadge } from '@/components/table/cells';
import { buttonColumn, RowButton } from '@/components/table/crud-table';
import { DataTable } from '@/components/table/data-table';
import { TableActionButton } from '@/components/table/table-action-button';
import { Modal } from '@/components/ui/modal';
import { toMajor, toMinor } from '@/features/products/api';
import { labelOf, PAYMENT_METHOD_COLORS, paymentMethodsQuery, type Payment } from '@/features/sales/api';
import { useRecordForm } from '@/hooks/use-record-form';
import { toOptions } from '@/lib/api/catalog';
import { formValues } from '@/lib/form-data';
import { COP_STEP, formatDate, formatMoney } from '@/lib/format';
import { accountApi, bucketLabel, type Account, type PaymentInput } from './api';
import { useAccountRefresh } from './use-account-refresh';

const COP = (minor: number) => formatMoney(minor, 'COP');
const MESSAGES = { created: '¡Pago registrado exitosamente!', updated: '¡Pago actualizado exitosamente!' };
/** El select no admite `null`: los productos sueltos van con valor vacío */
const LOOSE = '';

function PaymentForm({ account, record, onDone }: { account: Account; record: Payment | null; onDone: (saved: boolean) => void }) {
  const methods = useQuery(paymentMethodsQuery);
  const [method, setMethod] = useState(record?.method ?? '');
  const owed = account.buckets.filter((bucket) => bucket.balance > 0);
  const [saleId, setSaleId] = useState(owed[0]?.saleId ?? LOOSE);
  /** Un pago nuevo no puede pasar de lo que debe la compra elegida */
  const owedMinor = record ? undefined : owed.find((bucket) => (bucket.saleId ?? LOOSE) === saleId)?.balance;
  const [overpaid, setOverpaid] = useState(false);
  const saver = useMemo(
    () => ({
      create: (body: PaymentInput) => accountApi.createPayment(account.id, body),
      update: (id: string, body: Partial<PaymentInput>) => accountApi.updatePayment(id, body as PaymentInput),
    }),
    [account.id],
  );
  const form = useRecordForm(saver, { record, onSaved: () => onDone(true) }, MESSAGES);

  return (
    <RecordForm
      {...form.props}
      icon={<DollarIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Registrar Pago'}
      onSubmit={(element) => {
        const values = formValues(element, ['amount'] as const);
        const amountMinor = toMinor(values.amount);
        if (owedMinor !== undefined && amountMinor !== undefined && amountMinor > owedMinor) {
          setOverpaid(true);
          return;
        }
        form.submit(record ? { amountMinor, method } : { amountMinor, method, saleId: saleId || null });
      }}
      onCancel={() => onDone(false)}
    >
      {!record && (
        <SelectField
          label="Aplica a"
          name="saleId"
          required
          wide
          options={owed.map((bucket) => ({ value: bucket.saleId ?? LOOSE, label: `${bucketLabel(bucket)} · debe ${COP(bucket.balance)}` }))}
          value={saleId}
          onChange={(next) => {
            setSaleId(next);
            setOverpaid(false);
          }}
          errors={form.errors.saleId}
        />
      )}
      <InputField
        label="Monto (COP)"
        name="amount"
        type="number"
        required
        min={0}
        max={owedMinor === undefined ? undefined : toMajor(owedMinor)}
        step={COP_STEP}
        defaultValue={record ? toMajor(record.amountMinor) : undefined}
        onChange={() => setOverpaid(false)}
        placeholder="0"
        icon={<DollarIcon />}
        errors={overpaid && owedMinor !== undefined ? [`No puede pasar de lo que debe: ${COP(owedMinor)}.`] : form.errors.amountMinor}
      />
      <SelectField
        label="Método"
        name="method"
        required
        options={toOptions(methods.data)}
        placeholder="Selecciona un método"
        value={method}
        onChange={setMethod}
        errors={form.errors.method}
      />
    </RecordForm>
  );
}

type Editing = { kind: 'form'; payment: Payment | null } | { kind: 'delete'; payment: Payment } | null;

/** Pestaña Pagos: los abonos de la cuenta y a qué compra van */
export function PaymentsTab({ account }: { account: Account }) {
  const payments = useQuery(accountApi.paymentsQuery(account.id));
  const methods = useQuery(paymentMethodsQuery);
  const refresh = useAccountRefresh();
  const [editing, setEditing] = useState<Editing>(null);
  const close = () => setEditing(null);

  const remove = useMutation({
    mutationFn: (payment: Payment) => accountApi.removePayment(payment.id),
    onSuccess: () => {
      toast.success('¡Pago eliminado exitosamente!');
      close();
      void refresh();
    },
  });

  const columns = useMemo<ColumnDef<Payment, any>[]>(() => {
    const applied = (payment: Payment) => {
      const bucket = account.buckets.find((candidate) => candidate.saleId === payment.saleId);
      return bucket ? bucketLabel(bucket) : bucketLabel({ saleId: payment.saleId, date: payment.createdAt });
    };
    return [
      { id: 'amountMinor', accessorKey: 'amountMinor', header: 'Monto', cell: ({ row }) => <span className="tabular-nums">{COP(row.original.amountMinor)}</span> },
      {
        id: 'method',
        accessorKey: 'method',
        header: 'Método',
        meta: { className: 'text-center' },
        cell: ({ row }) => <StateBadge code={row.original.method} label={labelOf(methods.data, row.original.method)} colors={PAYMENT_METHOD_COLORS} />,
      },
      { id: 'applied', header: 'Aplica a', enableSorting: false, cell: ({ row }) => applied(row.original) },
      { id: 'createdAt', accessorKey: 'createdAt', header: 'Fecha', cell: ({ row }) => formatDate(row.original.createdAt) },
      buttonColumn<Payment>('edit', 'Editar', (row) => (
        <RowButton label={`Editar pago ${COP(row.amountMinor)}`} color="bg-blue-500 hover:bg-blue-700" onClick={() => setEditing({ kind: 'form', payment: row })}>
          <EditIcon className="size-5" />
        </RowButton>
      )),
      buttonColumn<Payment>('delete', 'Eliminar', (row) => (
        <RowButton label={`Eliminar pago ${COP(row.amountMinor)}`} color="bg-red-500 hover:bg-red-700" onClick={() => setEditing({ kind: 'delete', payment: row })}>
          <DeleteIcon className="size-5" />
        </RowButton>
      )),
    ];
  }, [account.buckets, methods.data]);

  const formPayment = editing?.kind === 'form' ? editing : null;
  return (
    <>
      <DataTable
        columns={columns}
        data={payments.data ?? []}
        getRowId={(row) => row.id}
        isLoading={payments.isPending}
        emptyMessage="No hay pagos registrados en esta cuenta."
        actions={
          <TableActionButton
            variant="create"
            label="Nuevo Pago"
            disabledReason={account.balance > 0 ? undefined : 'Esta cuenta no tiene deuda pendiente.'}
            onClick={() => setEditing({ kind: 'form', payment: null })}
          />
        }
      />
      <Modal isOpen={formPayment !== null} onClose={close} title={formPayment?.payment ? 'Edición Pago' : 'Nuevo Pago'}>
        {formPayment && (
          <PaymentForm
            account={account}
            record={formPayment.payment}
            onDone={(saved) => {
              close();
              if (saved) void refresh();
            }}
          />
        )}
      </Modal>
      <Modal isOpen={editing?.kind === 'delete'} onClose={close} title="Eliminar Pago">
        {editing?.kind === 'delete' && (
          <ConfirmDelete
            name={`${COP(editing.payment.amountMinor)} · ${labelOf(methods.data, editing.payment.method)}`}
            label="Pago seleccionado"
            isPending={remove.isPending}
            onConfirm={() => remove.mutate(editing.payment)}
            onCancel={close}
          />
        )}
      </Modal>
    </>
  );
}
