import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { FieldShell, SelectField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { CartIcon } from '@/components/icons';
import { labelOf, saleStatesQuery, type Sale, type SaleState } from '@/features/sales/api';
import { itemsTotal, SaleItemsField, type SaleItem } from '@/features/sales/sale-items';
import { useFormMutation } from '@/hooks/use-form-mutation';
import { formatDate, formatMoney } from '@/lib/format';
import { accountApi, type Account } from './api';

const COP = (minor: number) => formatMoney(minor, 'COP');

/** Un cargo a la cuenta se debe: no hay "pagado" */
const CHARGE_STATES: SaleState[] = ['CREDIT', 'SEPARATE', 'COMBINED'];

function TotalField({ minor }: { minor: number }) {
  const id = useId();
  return (
    <FieldShell id={id} label="Total a cargar" name="total">
      <output id={id} className="flex min-h-11 items-center rounded-lg bg-gray-50 px-4 text-lg font-semibold text-gray-900 tabular-nums">
        {COP(minor)}
      </output>
    </FieldShell>
  );
}

interface AddProductsFormProps {
  account: Account;
  /** Compras que no están saldadas: las únicas que reciben productos */
  sales: readonly Sale[];
  onDone: (saved: boolean) => void;
}

/** Carga productos fiados a una compra abierta del cliente */
export function AddProductsForm({ account, sales, onDone }: AddProductsFormProps) {
  const states = useQuery(saleStatesQuery);
  const [saleId, setSaleId] = useState(sales[0]?.id ?? '');
  const [items, setItems] = useState<SaleItem[]>([]);
  const [state, setState] = useState<SaleState>('CREDIT');
  const add = useFormMutation(
    () =>
      accountApi.addProducts(account.id, {
        saleId,
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          state: state === 'COMBINED' ? item.state : (state as SaleItem['state']),
        })),
      }),
    () => {
      toast.success('¡Producto agregado exitosamente!');
      onDone(true);
    },
  );

  const chargeStates = (states.data ?? []).filter((entry) => CHARGE_STATES.includes(entry.code as SaleState));
  const detailStates = (states.data ?? []).filter((entry) => entry.code !== 'COMBINED');

  return (
    <RecordForm
      mode="create"
      icon={<CartIcon className="size-8" />}
      submitLabel="Agregar Producto"
      isPending={add.isPending}
      error={add.formError}
      onSubmit={() => add.submit(undefined)}
      onCancel={() => onDone(false)}
    >
      <SelectField
        label="Compra"
        name="saleId"
        required
        wide
        options={sales.map((sale) => ({
          value: sale.id,
          label: `${formatDate(sale.createdAt)} · ${COP(sale.totalMinor)} · ${labelOf(states.data, sale.state)}`,
        }))}
        value={saleId}
        onChange={setSaleId}
        errors={add.fieldErrors.saleId}
      />
      <SaleItemsField
        items={items}
        onChange={(next) => setItems(next.map((item) => (item.state === 'PAID' ? { ...item, state: 'CREDIT' } : item)))}
        saleState={state}
        states={detailStates}
        errors={Object.entries(add.fieldErrors).flatMap(([key, messages]) => (key.startsWith('items') ? messages : []))}
      />
      <SelectField
        label="Estado"
        name="state"
        required
        options={chargeStates.map((entry) => ({ value: entry.code, label: entry.label }))}
        value={state}
        onChange={(next) => setState(next as SaleState)}
      />
      <TotalField minor={itemsTotal(items)} />
    </RecordForm>
  );
}
