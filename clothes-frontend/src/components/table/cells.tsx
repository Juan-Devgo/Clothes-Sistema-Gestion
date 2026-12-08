/** Celdas comunes de las tablas */

/** `-` si no hay valor */
export function orDash(value: string | null | undefined): string {
  return value?.trim() ? value : '-';
}

/** Valor de catálogo ausente (sin método, sin subcategoría...): un guion tenue */
export function Dash() {
  return <span className="text-gray-400">-</span>;
}

/** Texto largo recortado con el completo en el `title` */
export function Truncated({ text, width = 'max-w-56' }: { text: string; width?: string }) {
  return (
    <span className={`block truncate ${width}`} title={text}>
      {text}
    </span>
  );
}

/** Píldora sin color propio: más oscura que las filas pares (`bg-gray-100`) y con borde para no fundirse */
export const NEUTRAL_BADGE = 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 ring-inset';

/** Estado como píldora de color (`colors[code]`; neutra si no está) */
export function StateBadge({ code, label, colors }: { code: string; label: string; colors: Record<string, string> }) {
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${colors[code] ?? NEUTRAL_BADGE}`}>
      {label}
    </span>
  );
}
