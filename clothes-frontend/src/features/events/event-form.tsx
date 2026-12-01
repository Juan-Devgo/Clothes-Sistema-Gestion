import { InputField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { CalendarIcon, DescriptionIcon, TagIcon } from '@/components/icons';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { formValues } from '@/lib/form-data';
import { eventsApi, type Event } from './api';

const FIELDS = ['name', 'description', 'validFrom', 'validTo'] as const;

const MESSAGES = { created: 'Evento creado exitosamente.', updated: 'Evento actualizado exitosamente.' };

export function EventForm({ record, onCancel, ...props }: RecordFormProps<Event>) {
  const form = useRecordForm(eventsApi, { record, ...props }, MESSAGES);
  const errors = form.errors;

  return (
    <RecordForm
      {...form.props}
      icon={<CalendarIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Evento'}
      onSubmit={(element) => form.submit(formValues(element, FIELDS))}
      onCancel={onCancel}
    >
      <InputField
        label="Nombre"
        name="name"
        required
        wide
        defaultValue={record?.name}
        placeholder="Ej: Black Friday 2026"
        icon={<TagIcon />}
        errors={errors.name}
      />
      <TextAreaField
        label="Descripción"
        name="description"
        required
        wide
        defaultValue={record?.description}
        placeholder="Detalles del evento, promociones, alcance..."
        icon={<DescriptionIcon />}
        errors={errors.description}
      />
      <InputField label="Fecha Inicio" name="validFrom" type="date" required defaultValue={record?.validFrom} errors={errors.validFrom} />
      <InputField label="Fecha Fin" name="validTo" type="date" required defaultValue={record?.validTo} errors={errors.validTo} />
    </RecordForm>
  );
}
