import { useQueryClient } from '@tanstack/react-query';
import { InputField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { DescriptionIcon, HomeIcon, TagIcon } from '@/components/icons';
import { Modal } from '@/components/ui/modal';
import { useRecordForm } from '@/hooks/use-record-form';
import { formValues } from '@/lib/form-data';
import { locationsApi, locationsQuery, type Location } from './api';

const FIELDS = ['name', 'label', 'description'] as const;

const MESSAGES = { created: '¡Ubicación creada exitosamente!', updated: '¡Ubicación actualizada exitosamente!' };

interface CreateLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (location: Location) => void;
}

/** Crear una ubicación sin salir del formulario que la necesita (proveedores) */
export function CreateLocationModal({ isOpen, onClose, onCreated }: CreateLocationModalProps) {
  const queryClient = useQueryClient();
  const form = useRecordForm(
    locationsApi,
    {
      record: null,
      onSaved: (location) => {
        if (!location) return;
        queryClient.setQueryData(locationsQuery.queryKey, (current) =>
          [...(current ?? []), location].sort((a, b) => a.label.localeCompare(b.label)),
        );
        onCreated(location);
        onClose();
      },
    },
    MESSAGES,
  );
  const fieldErrors = form.errors;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Nueva Ubicación">
      <RecordForm
        {...form.props}
        icon={<HomeIcon className="size-8" />}
        submitLabel="Crear Ubicación"
        onSubmit={(element) => form.submit(formValues(element, FIELDS))}
        onCancel={onClose}
      >
        <InputField
          label="Código de la ciudad"
          name="name"
          required
          maxLength={16}
          placeholder="Ej: AXM"
          icon={<TagIcon />}
          className="uppercase"
          errors={fieldErrors.name}
        />
        <InputField
          label="Ciudad y departamento"
          name="label"
          required
          maxLength={128}
          placeholder="Ej: Armenia, Quindío"
          icon={<HomeIcon />}
          errors={fieldErrors.label}
        />
        <TextAreaField
          label="Descripción"
          name="description"
          wide
          placeholder="Ej: Capital del Quindío, zona cafetera."
          icon={<DescriptionIcon />}
          errors={fieldErrors.description}
        />
      </RecordForm>
    </Modal>
  );
}
