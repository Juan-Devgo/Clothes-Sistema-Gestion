/**
 * Fechas del negocio
 *
 * Las vigencias (promociones, eventos) son días sin hora. Un instante se
 * compara contra ellas por el día que era **en Colombia**, sin importar la zona
 * horaria del servidor.
 */

export const BUSINESS_TIME_ZONE = 'America/Bogota';

/**
 * Desfase de `BUSINESS_TIME_ZONE` respecto a UTC. Colombia no tiene horario de
 * verano desde 1993, así que es fijo: con él las agregaciones agrupan por día
 * u hora local también dentro de SQLite.
 */
export const BUSINESS_UTC_OFFSET_MINUTES = -300;

/** Fecha sin hora: `YYYY-MM-DD` */
export type DayKey = string;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// `en-CA` formatea como `YYYY-MM-DD`
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function isDayKey(value: unknown): value is DayKey {
  return typeof value === 'string' && DATE_ONLY.test(value);
}

/**
 * Día de negocio de una fecha. Una fecha sin hora se devuelve tal cual: pasarla
 * por `Date` la leería como medianoche UTC y en Colombia caería el día anterior.
 */
export function toDayKey(date: string | Date): DayKey {
  if (isDayKey(date)) return date;

  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    throw new RangeError(`Fecha inválida: ${String(date)}`);
  }
  return dayFormatter.format(parsed);
}

/** ¿Ese día cae dentro de la vigencia? Extremos incluidos; `null` deja el lado abierto */
export function isValidRangeOn(
  validFrom: DayKey | null,
  validTo: DayKey | null,
  date: string | Date,
): boolean {
  const day = toDayKey(date);
  if (validFrom && day < validFrom) return false;
  if (validTo && day > validTo) return false;
  return true;
}
