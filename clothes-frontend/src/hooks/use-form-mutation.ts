import { useMutation } from '@tanstack/react-query';
import { ApiError, type FieldErrors } from '@/lib/api/client';
import { errorMessage } from '@/lib/query-client';

const NO_FIELD_ERRORS: FieldErrors = {};

/**
 * Mutación de un formulario: el error se muestra en el formulario (no toast).
 * - `fieldErrors`: bajo cada campo (422).
 * - `formError`: cualquier otro error (401, 409, 429, red...).
 */
export function useFormMutation<I, O>(mutationFn: (input: I) => Promise<O>, onSuccess?: (data: O, input: I) => unknown) {
  const mutation = useMutation({ mutationFn, onSuccess, meta: { silentError: true } });
  const { error } = mutation;
  const fieldErrors = error instanceof ApiError ? error.fieldErrors : undefined;

  return {
    submit: mutation.mutate,
    isPending: mutation.isPending,
    fieldErrors: fieldErrors ?? NO_FIELD_ERRORS,
    formError: error && !fieldErrors ? errorMessage(error) : undefined,
  };
}
