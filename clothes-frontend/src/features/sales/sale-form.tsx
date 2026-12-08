import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FieldShell, InputField, SelectField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { DescriptionIcon, DollarIcon } from '@/components/icons';
import { Spinner } from '@/components/ui/fallback';
import { fullName } from '@/features/customers/api';
import { toMajor, toMinor } from '@/features/products/api';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { toOptions } from '@/lib/api/catalog';
import type { FieldErrors } from '@/lib/api/client';
import { formValues } from '@/lib/form-data';
import { COP_STEP, formatMoney } from '@/lib/format';
import {
  createdMessage,
  isOwed,
  needsMethod,
  paymentMethodsQuery,
  saleStatesQuery,
  saleViewQuery,
  salesApi,
  type DetailState,
  type Sale,
  type SaleInput,
  type SaleState,
  type SaleView,
} from './api';
import { CustomerField, type ChosenCustomer } from './customer-field';
import { itemOfDetail, itemsTotal, SaleItemsField, type SaleItem } from './sale-items';

const MESSAGES = { created: createdMessage, updated: '¡Venta actualizada exitosamente!' };

const FIELDS = ['description', 'firstPaymentAmount', 'firstPaymentMethod'] as const;

/** Errores de `items` y de cada `items.<i>.<campo>` juntos bajo la tabla */
const errorsUnder = (errors: FieldErrors, field: string) =>
  Object.entries(errors).flatMap(([key, messages]) => (key === field || key.startsWith(`${field}.`) ? messages : []));

const stateOfItem = (item: SaleItem, saleState: SaleState): DetailState =>
  saleState === 'COMBINED' ? item.state : saleState;

/** Total en vivo: productos más el ajuste */
function AmountField({ minor }: { minor: number }) {
  const id = useId();
  return (
    <FieldShell id={id} label="Monto" name="amount" hint="Se calcula con los productos y el ajuste.">
      <output id={id} className="flex min-h-11 items-center rounded-lg bg-gray-50 px-4 text-lg font-semibold text-gray-900 tabular-nums">
        {formatMoney(minor, 'COP')}
      </output>
    </FieldShell>
  );
}

/** `customer`: venta nueva desde la cuenta de un cliente, que no se cambia */
type SaleFormProps = RecordFormProps<Sale> & { customer?: ChosenCustomer };

function SaleFormBody({ record, view, onCancel, customer: preset, ...props }: SaleFormProps & { view: SaleView | null }) {
  const [customer, setCustomer] = useState<ChosenCustomer | null>(
    view ? { id: view.customerId, name: fullName(view.customer) } : (preset ?? null),
  );
  const [items, setItems] = useState<SaleItem[]>(() => view?.details.map(itemOfDetail) ?? []);
  const [saleState, setSaleState] = useState<SaleState>(view?.state ?? 'PAID');
  // Controlado: los métodos llegan después de montar y el valor inicial se perdería
  const [method, setMethod] = useState(view?.method ?? '');
  const [adjustment, setAdjustment] = useState(view?.adjustmentMinor ? String(toMajor(view.adjustmentMinor)) : '');
  const methods = useQuery(paymentMethodsQuery);
  const states = useQuery(saleStatesQuery);
  const form = useRecordForm(salesApi, { record, ...props }, MESSAGES);
  const errors = form.errors;

  const detailStates = (states.data ?? []).filter((state) => state.code !== 'COMBINED');
  const adjustmentMinor = toMinor(adjustment) ?? 0;
  const itemStates = items.map((item) => stateOfItem(item, saleState));
  const owes = itemStates.some(isOwed);
  const asksFirstPayment = !record && owes;
  // Solo lo pagado de contado exige método; lo fiado o separado aún no recibió dinero
  const methodRequired = saleState === 'PAID' || needsMethod(itemStates);

  function changeSaleState(next: SaleState) {
    // Al pasar a combinado cada producto arranca con el estado que tenía la venta
    if (next === 'COMBINED' && saleState !== 'COMBINED') setItems((current) => current.map((item) => ({ ...item, state: saleState })));
    setSaleState(next);
  }

  function submit(element: HTMLFormElement) {
    const values = formValues(element, FIELDS);
    const body: SaleInput = {
      method: method || null,
      description: values.description,
      adjustmentMinor,
      items: items.map((item) => ({
        ...(item.id ? { id: item.id } : {}),
        productId: item.productId,
        quantity: item.quantity,
        state: stateOfItem(item, saleState),
      })),
    };
    if (record) return form.submit(body);
    const amountMinor = asksFirstPayment ? toMinor(values.firstPaymentAmount) : undefined;
    form.submit({
      customerId: customer?.id ?? '',
      ...body,
      firstPayment: amountMinor ? { amountMinor, method: values.firstPaymentMethod || method } : null,
    });
  }

  return (
    <RecordForm
      {...form.props}
      icon={<DollarIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Venta'}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <CustomerField value={customer} onChange={record || preset ? undefined : setCustomer} errors={errors.customerId} />
      <SaleItemsField
        items={items}
        onChange={setItems}
        saleState={saleState}
        states={detailStates}
        errors={errorsUnder(errors, 'items')}
      />
      <AmountField minor={itemsTotal(items) + adjustmentMinor} />
      <InputField
        label="Ajuste (COP)"
        name="adjustment"
        type="number"
        step={COP_STEP}
        defaultValue={adjustment}
        onChange={setAdjustment}
        placeholder="0"
        hint="Negativo descuenta, positivo incrementa."
        icon={<DollarIcon />}
        errors={errors.adjustmentMinor}
      />
      <SelectField
        label="Estado"
        name="state"
        required
        options={toOptions(states.data)}
        value={saleState}
        onChange={(next) => changeSaleState(next as SaleState)}
        hint={saleState === 'COMBINED' ? 'Elige el estado de cada producto en la tabla.' : undefined}
      />
      <SelectField
        label="Método de Pago"
        name="method"
        required={methodRequired}
        options={toOptions(methods.data)}
        placeholder={methodRequired ? 'Selecciona un método' : 'Sin método'}
        value={method}
        onChange={setMethod}
        hint={methodRequired ? undefined : 'Opcional: nada se paga de contado.'}
        errors={errors.method}
      />
      {asksFirstPayment && (
        <>
          <InputField
            label="Pago inicial (COP)"
            name="firstPaymentAmount"
            type="number"
            min={0}
            step={COP_STEP}
            placeholder="Opcional"
            hint="El abono queda registrado sobre esta compra."
            icon={<DollarIcon />}
            errors={[...(errors.firstPayment ?? []), ...(errors['firstPayment.amountMinor'] ?? [])]}
          />
          <SelectField
            label="Método del pago inicial"
            name="firstPaymentMethod"
            options={toOptions(methods.data)}
            placeholder={method ? 'El mismo de la venta' : 'Selecciona un método'}
            errors={errors['firstPayment.method']}
          />
        </>
      )}
      <TextAreaField
        label="Descripción"
        name="description"
        wide
        maxLength={500}
        defaultValue={view?.description}
        placeholder="Detalles de la venta, observaciones, etc."
        icon={<DescriptionIcon />}
        errors={errors.description}
      />
    </RecordForm>
  );
}

/** Crear o editar una venta; al editar trae primero sus productos */
export function SaleForm(props: SaleFormProps) {
  const id = props.record?.id;
  const view = useQuery({ ...saleViewQuery(id ?? ''), enabled: id !== undefined });
  if (id && !view.data) return <Spinner message="Cargando venta..." />;
  return <SaleFormBody {...props} view={view.data ?? null} />;
}
