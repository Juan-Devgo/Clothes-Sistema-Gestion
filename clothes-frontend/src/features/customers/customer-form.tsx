import { InputField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { CakeIcon, EmailIcon, HeartIcon, PersonIcon, PhoneIcon } from '@/components/icons';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { formValues } from '@/lib/form-data';
import { customersApi, type Customer } from './api';

const FIELDS = ['firstName', 'lastName', 'phone', 'email', 'birthdate', 'tastes'] as const;

const MESSAGES = { created: '¡Cliente creado exitosamente!', updated: '¡Cliente actualizado exitosamente!' };

export function CustomerForm({ record, onCancel, ...props }: RecordFormProps<Customer>) {
  const form = useRecordForm(customersApi, { record, ...props }, MESSAGES);
  const errors = form.errors;

  return (
    <RecordForm
      {...form.props}
      icon={<PersonIcon />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Cliente'}
      onSubmit={(element) => form.submit(formValues(element, FIELDS))}
      onCancel={onCancel}
    >
      <InputField label="Nombre" name="firstName" required defaultValue={record?.firstName} placeholder="Ej: María" errors={errors.firstName} />
      <InputField label="Apellido" name="lastName" required defaultValue={record?.lastName} placeholder="Ej: García" errors={errors.lastName} />
      <InputField
        label="Teléfono"
        name="phone"
        type="tel"
        required
        defaultValue={record?.phone}
        placeholder="Ej: +57 300 123 4567"
        icon={<PhoneIcon />}
        errors={errors.phone}
      />
      <InputField
        label="Email"
        name="email"
        type="email"
        defaultValue={record?.email ?? undefined}
        placeholder="Ej: maria@email.com"
        icon={<EmailIcon />}
        errors={errors.email}
      />
      <InputField
        label="Fecha de nacimiento"
        name="birthdate"
        type="date"
        defaultValue={record?.birthdate ?? undefined}
        icon={<CakeIcon />}
        errors={errors.birthdate}
      />
      <TextAreaField
        label="Gustos/Preferencias"
        name="tastes"
        wide
        maxLength={1024}
        defaultValue={record?.tastes ?? undefined}
        placeholder="Preferencias de productos, estilo, tallas, colores, etc."
        icon={<HeartIcon />}
        errors={errors.tastes}
      />
    </RecordForm>
  );
}
