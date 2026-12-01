/** Valores de texto de un formulario: `{ name: value }` */
export function formValues<T extends string>(form: HTMLFormElement, names: readonly T[]): Record<T, string> {
  const data = new FormData(form);
  return Object.fromEntries(names.map((name) => [name, String(data.get(name) ?? '')])) as Record<T, string>;
}

/** Campo numérico: vacío → `undefined` (la API responde "Campo requerido" o usa su valor por defecto) */
export function numberOrUndefined(value: string): number | undefined {
  return value.trim() === '' ? undefined : Number(value);
}
