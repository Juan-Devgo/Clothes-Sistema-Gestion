import { useState } from 'react';
import { InputField, SelectField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { CalendarIcon, DescriptionIcon, DollarIcon, TagIcon } from '@/components/icons';
import { toMajor, toMinor } from '@/features/products/api';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { formValues, numberOrUndefined } from '@/lib/form-data';
import { COP_STEP } from '@/lib/format';
import { DISCOUNT_TYPES, promosApi, type DiscountType, type Promo } from './api';
import { ProductsField } from './products-field';

const FIELDS = ['name', 'description', 'discountType', 'discountValue', 'validFrom', 'validTo'] as const;

const MESSAGES = { created: '¡Promoción creada exitosamente!', updated: '¡Promoción actualizada exitosamente!' };

/** El monto fijo se escribe en pesos; el porcentaje, entero */
function discountInput(type: DiscountType, value: string) {
  return type === 'fixed' ? toMinor(value) : numberOrUndefined(value);
}

export function PromoForm({ record, onCancel, ...props }: RecordFormProps<Promo>) {
  const [discountType, setDiscountType] = useState<DiscountType>(record?.discountType ?? 'percentage');
  const [productIds, setProductIds] = useState<string[]>(record?.productIds ?? []);
  const form = useRecordForm(promosApi, { record, ...props }, MESSAGES);
  const errors = form.errors;

  const discountDefault = record
    ? String(record.discountType === 'fixed' ? toMajor(record.discountValue) : record.discountValue)
    : undefined;

  return (
    <RecordForm
      {...form.props}
      icon={<TagIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Promoción'}
      onSubmit={(element) => {
        const values = formValues(element, FIELDS);
        form.submit({ ...values, discountValue: discountInput(discountType, values.discountValue), productIds });
      }}
      onCancel={onCancel}
    >
      <InputField
        label="Nombre"
        name="name"
        required
        wide
        maxLength={100}
        defaultValue={record?.name}
        placeholder="Ej: Black Friday 2026"
        icon={<TagIcon />}
        errors={errors.name}
      />
      <SelectField
        label="Tipo de descuento"
        name="discountType"
        required
        options={DISCOUNT_TYPES}
        value={discountType}
        onChange={(type) => setDiscountType(type as DiscountType)}
        errors={errors.discountType}
      />
      <InputField
        key={discountType}
        label={discountType === 'fixed' ? 'Monto (COP)' : 'Porcentaje'}
        name="discountValue"
        type="number"
        required
        min={discountType === 'fixed' ? 0 : 1}
        max={discountType === 'percentage' ? 100 : undefined}
        step={discountType === 'fixed' ? COP_STEP : 1}
        defaultValue={record?.discountType === discountType ? discountDefault : undefined}
        placeholder={discountType === 'fixed' ? 'Ej: 20000' : 'Ej: 25'}
        icon={<DollarIcon />}
        errors={errors.discountValue}
      />
      <InputField
        label="Vigente desde"
        name="validFrom"
        type="date"
        required
        defaultValue={record?.validFrom ?? undefined}
        icon={<CalendarIcon className="size-4" />}
        errors={errors.validFrom}
      />
      <InputField
        label="Vigente hasta"
        name="validTo"
        type="date"
        required
        defaultValue={record?.validTo ?? undefined}
        icon={<CalendarIcon className="size-4" />}
        errors={errors.validTo}
      />
      <ProductsField value={productIds} onChange={setProductIds} errors={errors.productIds} />
      <TextAreaField
        label="Descripción"
        name="description"
        wide
        maxLength={500}
        defaultValue={record?.description}
        placeholder="Detalles, condiciones, productos aplicables, etc."
        icon={<DescriptionIcon />}
        errors={errors.description}
      />
    </RecordForm>
  );
}
