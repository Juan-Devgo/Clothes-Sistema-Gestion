/** Celdas comunes de las tablas */

/** `-` si no hay valor */
export function orDash(value: string | null | undefined): string {
  return value?.trim() ? value : '-';
}

/** Texto largo recortado con el completo en el `title` */
export function Truncated({ text, width = 'max-w-56' }: { text: string; width?: string }) {
  return (
    <span className={`block truncate ${width}`} title={text}>
      {text}
    </span>
  );
}

/** Estado como píldora de color (`colors[code]`; gris si no está) */
export function StateBadge({ code, label, colors }: { code: string; label: string; colors: Record<string, string> }) {
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${colors[code] ?? 'bg-gray-100 text-gray-800'}`}>
      {label}
    </span>
  );
}
