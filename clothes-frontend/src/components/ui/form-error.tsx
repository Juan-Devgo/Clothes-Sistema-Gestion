/** Errores de un campo (`ApiError.fieldErrors[campo]`) */
export function FormError({ errors }: { errors: readonly string[] | undefined }) {
  if (!errors?.length) return null;

  return (
    <div role="alert">
      {errors.map((error) => (
        <p key={error} className="mt-1 text-sm text-red-800">
          {error}
        </p>
      ))}
    </div>
  );
}
