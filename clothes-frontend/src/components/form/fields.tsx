import { createContext, useContext, useId, type ChangeEvent, type ReactNode } from 'react';
import { FormError } from '@/components/ui/form-error';
import type { BulkFields } from '@/hooks/use-record-form';

/** Crear (verde) o editar (azul), como los formularios de la app anterior */
export type FormMode = 'create' | 'edit';

export const MODE_THEME: Record<FormMode, { badge: string; ring: string; button: string }> = {
  create: { badge: 'bg-green-100 text-green-600', ring: 'focus:ring-green-500', button: 'bg-green-600 hover:bg-green-700' },
  edit: { badge: 'bg-blue-100 text-blue-600', ring: 'focus:ring-blue-500', button: 'bg-blue-600 hover:bg-blue-700' },
};

export const FormModeContext = createContext<FormMode>('create');

/** En edición masiva, cada campo se marca para cambiarlo (`useRecordForm`) */
export const BulkFieldsContext = createContext<BulkFields | undefined>(undefined);

const control =
  'w-full rounded-lg border border-gray-200 bg-gray-50 py-2.5 pr-4 transition-all focus:border-transparent focus:bg-white focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-red-700';

interface FieldProps {
  label: string;
  name: string;
  required?: boolean;
  /** Errores del campo (422 de la API) */
  errors?: readonly string[];
  icon?: ReactNode;
  /** Ocupa las dos columnas del formulario */
  wide?: boolean;
  /** Ayuda bajo el campo */
  hint?: ReactNode;
}

function useControlClass(icon: ReactNode, extra = '') {
  const { ring } = MODE_THEME[useContext(FormModeContext)];
  return `${control} ${ring} ${icon ? 'pl-11' : 'pl-4'} ${extra}`;
}

/** Atributos comunes del control: en edición masiva, apagado hasta marcar "Cambiar" */
function useControlProps({ name, required, errors }: FieldProps) {
  const bulk = useContext(BulkFieldsContext);
  return {
    name,
    required: bulk ? false : required,
    disabled: bulk ? !bulk.enabled.has(name) : undefined,
    'aria-invalid': Boolean(errors?.length),
  };
}

/** En edición masiva, si el campo está marcado para cambiarse; fuera de ella, siempre */
export function useFieldEnabled(name: string): boolean {
  const bulk = useContext(BulkFieldsContext);
  return !bulk || bulk.enabled.has(name);
}

/** Etiqueta, casilla "Cambiar" (masiva) y errores de un campo; el control va adentro */
export function FieldShell({
  id,
  label,
  required,
  errors,
  icon,
  wide,
  hint,
  iconTop = false,
  children,
  name,
}: FieldProps & { id: string; iconTop?: boolean; children: ReactNode }) {
  const bulk = useContext(BulkFieldsContext);
  return (
    <div className={`flex flex-col ${wide ? 'md:col-span-2' : ''}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-gray-600">
          {label} {required && !bulk && <span className="text-red-500">*</span>}
        </label>
        {bulk && (
          <label className="flex cursor-pointer items-center gap-1 text-xs text-gray-500">
            <input
              type="checkbox"
              checked={bulk.enabled.has(name)}
              onChange={() => bulk.toggle(name)}
              className="size-3.5 cursor-pointer accent-blue-600"
            />
            Cambiar
          </label>
        )}
      </div>
      <div className="relative">
        {icon && (
          <span className={`absolute left-4 text-gray-400 ${iconTop ? 'top-3' : 'top-1/2 -translate-y-1/2'}`}>{icon}</span>
        )}
        {children}
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      <FormError errors={errors} />
    </div>
  );
}

interface InputFieldProps extends FieldProps {
  type?: 'text' | 'email' | 'tel' | 'number' | 'date';
  defaultValue?: string | number | null;
  placeholder?: string;
  maxLength?: number;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  className?: string;
  /** Avisa cada cambio; el campo sigue sin controlar */
  onChange?: (value: string) => void;
}

export function InputField({
  type = 'text',
  defaultValue,
  placeholder,
  maxLength,
  min,
  max,
  step,
  className,
  onChange,
  ...field
}: InputFieldProps) {
  const id = useId();
  const classes = useControlClass(field.icon, className);
  const controlProps = useControlProps(field);
  return (
    <FieldShell id={id} {...field}>
      <input
        id={id}
        {...controlProps}
        type={type}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        maxLength={maxLength}
        min={min}
        max={max}
        step={step}
        onChange={onChange && ((event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value))}
        className={classes}
      />
    </FieldShell>
  );
}

interface TextAreaFieldProps extends FieldProps {
  defaultValue?: string | null;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
}

export function TextAreaField({ defaultValue, placeholder, rows = 3, maxLength, ...field }: TextAreaFieldProps) {
  const id = useId();
  const classes = useControlClass(field.icon, 'resize-none');
  const controlProps = useControlProps(field);
  return (
    <FieldShell id={id} iconTop {...field}>
      <textarea
        id={id}
        {...controlProps}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        rows={rows}
        maxLength={maxLength}
        className={classes}
      />
    </FieldShell>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectFieldProps extends FieldProps {
  options: readonly SelectOption[];
  /** Opción vacía al principio (sin valor) */
  placeholder?: string;
  value?: string;
  defaultValue?: string | null;
  onChange?: (value: string) => void;
  disabled?: boolean;
}

export function SelectField({ options, placeholder, value, defaultValue, onChange, disabled, ...field }: SelectFieldProps) {
  const id = useId();
  const classes = useControlClass(field.icon, 'cursor-pointer appearance-none');
  const controlProps = useControlProps(field);
  const controlled = value === undefined ? { defaultValue: defaultValue ?? '' } : { value };
  return (
    <FieldShell id={id} {...field}>
      <select
        id={id}
        {...controlProps}
        disabled={controlProps.disabled || disabled}
        {...controlled}
        onChange={onChange && ((event: ChangeEvent<HTMLSelectElement>) => onChange(event.target.value))}
        className={classes}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}
