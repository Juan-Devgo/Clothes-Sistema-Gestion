import { useId, type FormEvent, type ReactNode } from 'react';
import { FormError } from '@/components/ui/form-error';

/** Tarjeta centrada de las páginas de acceso (login, registro, recuperación) */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-white px-4 text-gray-800">
      <div className="w-full max-w-sm rounded-3xl border border-gray-200 shadow-2xl sm:w-96">
        <div className="mx-2 my-4 text-center">
          <h1 className="text-2xl sm:text-3xl md:text-4xl">{title}</h1>
          <p className="mt-1 text-sm text-gray-500">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

interface FormProps {
  onSubmit: (form: HTMLFormElement) => void;
  isPending: boolean;
  submitLabel: string;
  pendingLabel?: string;
  /** Error general (no de un campo) */
  error?: string;
  /** Deshabilita el botón aunque no haya envío en curso */
  incomplete?: boolean;
  children: ReactNode;
  className?: string;
}

/** Formulario con error general, campos deshabilitados al enviar y botón de envío */
export function Form({
  onSubmit,
  isPending,
  submitLabel,
  pendingLabel = 'Cargando...',
  error,
  incomplete = false,
  children,
  className = 'my-4 px-6',
}: FormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(event.currentTarget);
  };

  return (
    <form onSubmit={handleSubmit} className={className}>
      <fieldset disabled={isPending} className="flex flex-col gap-2">
        {children}
        {error && (
          <p role="alert" className="text-sm text-red-800">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={incomplete}
          className="mt-3 cursor-pointer rounded-2xl bg-[#F7D2E0] p-1 font-semibold transition-colors duration-300 hover:bg-[#F3B3CB] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? pendingLabel : submitLabel}
        </button>
      </fieldset>
    </form>
  );
}

interface TextFieldProps {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'password';
  autoComplete?: string;
  errors?: readonly string[];
}

export function TextField({ label, name, type = 'text', autoComplete, errors }: TextFieldProps) {
  const id = useId();
  const invalid = Boolean(errors?.length);

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required
        aria-invalid={invalid}
        className="rounded border border-black px-2 py-1 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-red-700"
      />
      <FormError errors={errors} />
    </div>
  );
}
