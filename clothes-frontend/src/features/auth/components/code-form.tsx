import { useState } from 'react';
import { FormError } from '@/components/ui/form-error';
import { Form } from './auth-form';
import { CodeInput } from './code-input';

const CODE_LENGTH = 4;

interface CodeFormProps {
  submitLabel: string;
  isPending: boolean;
  onSubmit: (code: string) => void;
  errors?: readonly string[];
  formError?: string;
}

/** Formulario del código de 4 dígitos (registro y recuperación) */
export function CodeForm({ submitLabel, isPending, onSubmit, errors, formError }: CodeFormProps) {
  const [code, setCode] = useState('');

  return (
    <Form
      onSubmit={() => onSubmit(code)}
      isPending={isPending}
      pendingLabel="Procesando..."
      submitLabel={submitLabel}
      error={formError}
      incomplete={code.length < CODE_LENGTH}
    >
      <CodeInput length={CODE_LENGTH} onChange={setCode} disabled={isPending} />
      <div className="text-center">
        <FormError errors={errors} />
      </div>
    </Form>
  );
}
