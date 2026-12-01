import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { InputField, SelectField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { DescriptionIcon, EmailIcon, HomeIcon, PersonIcon, PhoneIcon, TagIcon } from '@/components/icons';
import { CreateLocationModal } from '@/features/locations/create-location-modal';
import { locationsQuery } from '@/features/locations/api';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { formValues } from '@/lib/form-data';
import { suppliersApi, type Supplier } from './api';

const FIELDS = ['name', 'phone', 'email', 'offeredProducts', 'locationId'] as const;

const MESSAGES = { created: '¡Proveedor creado exitosamente!', updated: '¡Proveedor actualizado exitosamente!' };

/** Opción que abre el modal de nueva ubicación en lugar de elegir una */
const CREATE_LOCATION = '__create_location__';

export function SupplierForm({ record, onCancel, ...props }: RecordFormProps<Supplier>) {
  const form = useRecordForm(suppliersApi, { record, ...props }, MESSAGES);
  const fieldErrors = form.errors;
  const locations = useQuery(locationsQuery);
  const [locationId, setLocationId] = useState(record?.locationId ?? '');
  const [creatingLocation, setCreatingLocation] = useState(false);

  const options = [
    { value: CREATE_LOCATION, label: '+ Crear nueva ubicación' },
    ...(locations.data ?? []).map((location) => ({ value: location.id, label: `${location.name} - ${location.label}` })),
  ];

  return (
    <>
      <RecordForm
        {...form.props}
        icon={<PersonIcon />}
        submitLabel={record ? 'Guardar Cambios' : 'Crear Proveedor'}
        onSubmit={(element) => form.submit(formValues(element, FIELDS))}
        onCancel={onCancel}
      >
        <InputField
          label="Nombre"
          name="name"
          required
          wide
          defaultValue={record?.name}
          placeholder="Ej: Textiles del Valle S.A.S."
          icon={<TagIcon />}
          errors={fieldErrors.name}
        />
        <InputField
          label="Teléfono"
          name="phone"
          type="tel"
          defaultValue={record?.phone}
          placeholder="+573001234567"
          icon={<PhoneIcon />}
          errors={fieldErrors.phone}
        />
        <InputField
          label="Email"
          name="email"
          type="email"
          defaultValue={record?.email}
          placeholder="contacto@proveedor.com"
          icon={<EmailIcon />}
          errors={fieldErrors.email}
        />
        <TextAreaField
          label="Productos que ofrece"
          name="offeredProducts"
          required
          wide
          defaultValue={record?.offeredProducts}
          placeholder="Ej: Telas, hilos, botones, cremalleras..."
          icon={<DescriptionIcon />}
          errors={fieldErrors.offeredProducts}
        />
        <SelectField
          label="Ubicación"
          name="locationId"
          placeholder="Selecciona una ubicación"
          options={options}
          value={locationId}
          onChange={(value) => (value === CREATE_LOCATION ? setCreatingLocation(true) : setLocationId(value))}
          icon={<HomeIcon />}
          errors={fieldErrors.locationId}
        />
      </RecordForm>
      <CreateLocationModal
        isOpen={creatingLocation}
        onClose={() => setCreatingLocation(false)}
        onCreated={(location) => setLocationId(location.id)}
      />
    </>
  );
}
