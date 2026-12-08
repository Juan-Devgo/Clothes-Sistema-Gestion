/**
 * Formatos de fecha y dinero para mostrar.
 *
 * Los montos llegan de la API en unidades mínimas (centavos): COP 120.000 es
 * `12_000_000` y USD 12,50 es `1_250`.
 */

export type CurrencyCode = 'COP' | 'USD';

const MINOR_PER_MAJOR = 100;

/**
 * Paso de los campos de pesos: las flechas suben o bajan de a $1.000.
 *
 * El paso cuenta desde `min`: con `min={1}` las flechas darían 1.001, 2.001…,
 * por eso los campos de pesos usan `min={0}` (el backend rechaza el cero).
 * Los formularios van con `noValidate`, así que se puede escribir cualquier
 * monto, como 49.900.
 */
export const COP_STEP = 1000;

/** El negocio maneja pesos enteros; los dólares sí llevan centavos */
const FRACTION_DIGITS: Record<CurrencyCode, number> = { COP: 0, USD: 2 };

const BUSINESS_TIME_ZONE = 'America/Bogota';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** `COP $120.000`, `USD $12,50`, `COP -$5.000` */
export function formatMoney(minor: number, currency: CurrencyCode): string {
  const digits = FRACTION_DIGITS[currency];
  const amount = new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(minor) / MINOR_PER_MAJOR);
  return `${currency} ${minor < 0 ? '-' : ''}$${amount}`;
}

/**
 * `21 jul 2026`; `-` si no hay fecha o no es válida.
 *
 * Una fecha sin hora (`2026-07-21`) se muestra tal cual; una con hora se
 * muestra en la hora de Bogotá, como evalúa las fechas el backend.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: DATE_ONLY.test(value) ? 'UTC' : BUSINESS_TIME_ZONE,
  })
    .format(date)
    .replace('.', '');
}

/** Hoy en Bogotá como `YYYY-MM-DD`, como evalúa la vigencia el backend */
export function todayKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE }).format(now);
}

/** `1.234` */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat('es-CO').format(value);
}

/** `30 nov`: día y mes de una fecha sin hora (`2026-11-30`), sin el año */
export function formatDayMonth(dayKey: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(dayKey)).replace('.', '');
}
