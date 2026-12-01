import { useQuery } from '@tanstack/react-query';
import { InputField, SelectField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { BoxIcon, PersonIcon, TagIcon } from '@/components/icons';
import { supplierOptionsQuery } from '@/features/suppliers/api';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { toOptions } from '@/lib/api/catalog';
import { formValues, numberOrUndefined } from '@/lib/form-data';
import { suppliesApi, supplyStatesQuery, type Supply } from './api';

const FIELDS = ['name', 'stock', 'state', 'supplierId'] as const;

const MESSAGES = { created: '¡Insumo creado exitosamente!', updated: '¡Insumo actualizado exitosamente!' };

export function SupplyForm({ record, onCancel, ...props }: RecordFormProps<Supply>) {
  const form = useRecordForm(suppliesApi, { record, ...props }, MESSAGES);
  const fieldErrors = form.errors;
  const states = useQuery(supplyStatesQuery);
  const suppliers = useQuery(supplierOptionsQuery);

  return (
    <RecordForm
      {...form.props}
      icon={<BoxIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Insumo'}
      onSubmit={(element) => {
        const values = formValues(element, FIELDS);
        form.submit({ ...values, stock: numberOrUndefined(values.stock) });
      }}
      onCancel={onCancel}
    >
      <InputField
        label="Nombre"
        name="name"
        required
        wide
        defaultValue={record?.name}
        placeholder="Ej: Etiquetas para ropa"
        icon={<TagIcon />}
        errors={fieldErrors.name}
      />
      <InputField
        label="Stock"
        name="stock"
        type="number"
        required
        min={0}
        step={1}
        defaultValue={record?.stock}
        placeholder="0"
        errors={fieldErrors.stock}
      />
      <SelectField
        label="Estado"
        name="state"
        required
        placeholder="Selecciona un estado"
        options={toOptions(states.data)}
        // Sin `key`, el valor por defecto se pierde si las opciones llegan después
        key={states.data ? 'loaded' : 'loading'}
        defaultValue={record?.state}
        errors={fieldErrors.state}
      />
      <SelectField
        label="Proveedor"
        name="supplierId"
        wide
        placeholder="Selecciona un proveedor"
        options={(suppliers.data ?? []).map((supplier) => ({ value: supplier.id, label: supplier.name }))}
        key={suppliers.data ? 'suppliers' : 'no-suppliers'}
        defaultValue={record?.supplierId}
        icon={<PersonIcon className="size-4" />}
        errors={fieldErrors.supplierId}
      />
    </RecordForm>
  );
}
