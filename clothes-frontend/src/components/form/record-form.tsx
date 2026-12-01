import type { FormEvent, ReactNode } from 'react';
import { CheckedIcon, DeleteIcon, WarningIcon } from '@/components/icons';
import type { BulkFields } from '@/hooks/use-record-form';
import { BulkFieldsContext, FormModeContext, MODE_THEME, type FormMode } from './fields';

const cancelButton =
  'flex-1 cursor-pointer rounded-lg border border-gray-300 px-4 py-2.5 font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';
const submitButton =
  'flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export function ButtonSpinner() {
  return <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-white border-t-transparent" />;
}

interface FormButtonsProps {
  isPending: boolean;
  submitLabel: string;
  pendingLabel?: string;
  /** Clases de color del botón de envío */
  color: string;
  icon?: ReactNode;
  onCancel?: () => void;
  disabled?: boolean;
}

/** Cancelar + enviar, a lo ancho */
export function FormButtons({ isPending, submitLabel, pendingLabel = 'Procesando...', color, icon = <CheckedIcon />, onCancel, disabled }: FormButtonsProps) {
  return (
    <div className="flex w-full gap-3 md:col-span-2">
      {onCancel && (
        <button type="button" onClick={onCancel} disabled={isPending} className={cancelButton}>
          Cancelar
        </button>
      )}
      <button type="submit" disabled={isPending || disabled} className={`${submitButton} ${color}`}>
        {isPending ? <ButtonSpinner /> : icon}
        {isPending ? pendingLabel : submitLabel}
      </button>
    </div>
  );
}

/**
 * Manejador de envío sin recargar. Corta la propagación: aunque los modales son
 * portales, el evento sintético de React sube por el árbol de componentes, y el
 * formulario de un modal (el selector de productos dentro del formulario de la
 * promoción) también enviaría el de afuera.
 */
export function submitWith(onSubmit: (form: HTMLFormElement) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onSubmit(event.currentTarget);
  };
}

/** Error general del formulario (no de un campo) */
export function FormAlert({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-red-800 md:col-span-2">
      {message}
    </p>
  );
}

interface RecordFormProps {
  mode: FormMode;
  /** Ícono del círculo de arriba */
  icon: ReactNode;
  submitLabel: string;
  isPending: boolean;
  error?: string;
  onSubmit: (form: HTMLFormElement) => void;
  onCancel?: () => void;
  /** Edición masiva: los campos se marcan para cambiarlos */
  bulk?: BulkFields;
  children: ReactNode;
}

/** Formulario de crear o editar un registro: ícono, campos en dos columnas y botones */
export function RecordForm({ mode, icon, submitLabel, isPending, error, onSubmit, onCancel, bulk, children }: RecordFormProps) {
  const theme = MODE_THEME[mode];
  const label = bulk ? `Guardar en ${bulk.count} registros` : submitLabel;
  return (
    <FormModeContext value={mode}>
      <BulkFieldsContext value={bulk}>
      <form onSubmit={submitWith(onSubmit)} className="w-full" noValidate>
        <div className="mb-6 flex justify-center">
          <div className={`flex size-16 items-center justify-center rounded-full ${theme.badge}`}>{icon}</div>
        </div>
        <fieldset disabled={isPending} className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {children}
          <FormAlert message={error} />
          <FormButtons isPending={isPending} submitLabel={label} color={theme.button} onCancel={onCancel} />
        </fieldset>
      </form>
      </BulkFieldsContext>
    </FormModeContext>
  );
}

interface ConfirmDeleteProps {
  /** Nombre del registro (o resumen de la selección) */
  name: string;
  isPending: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
  /** Aviso extra: qué más se borra */
  warning?: ReactNode;
  message?: string;
  label?: string;
}

/** Confirmación de borrado de la app anterior */
export function ConfirmDelete({
  name,
  isPending,
  onConfirm,
  onCancel,
  warning,
  message = '¿Estás seguro de que deseas eliminar este registro? Esta acción no se puede deshacer.',
  label = 'Registro seleccionado',
}: ConfirmDeleteProps) {
  return (
    <form onSubmit={submitWith(onConfirm)} className="flex flex-col items-center text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-red-100">
        <WarningIcon />
      </div>
      <h3 className="mb-2 text-lg font-semibold text-gray-900">Confirmar eliminación</h3>
      <p className="mb-4 text-gray-500">{message}</p>
      {warning && (
        <div role="note" className="mb-4 w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {warning}
        </div>
      )}
      <div className="mb-6 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
        <p className="text-sm text-gray-500">{label}</p>
        <p className="truncate font-medium text-gray-900">{name}</p>
      </div>
      <FormButtons
        isPending={isPending}
        submitLabel="Eliminar"
        pendingLabel="Eliminando..."
        color="bg-red-600 hover:bg-red-700"
        icon={<DeleteIcon />}
        onCancel={onCancel}
      />
    </form>
  );
}
