import * as z from 'zod';
import { isDayKey } from './dates';

/** Reglas de campo que comparten varios módulos */

export const REQUIRED = 'Campo requerido';

/** Teléfono internacional: `+573001234567` */
const E164 = /^\+[1-9]\d{1,14}$/;

export const DAY_FORMAT = 'El formato de la fecha debe ser YYYY-MM-DD';

const blankToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value);

/** Campo opcional: vacío, `null` o ausente quedan en `null` */
export function nullable<T extends z.ZodType>(schema: T) {
  return z.preprocess(blankToNull, schema.nullish()).transform((value) => value ?? null);
}

export function text(min: number, max: number, messages: { short: string; long: string }) {
  return z.string(REQUIRED).trim().min(min, messages.short).max(max, messages.long);
}

export function phone(message: string) {
  return z.string(REQUIRED).trim().regex(E164, message);
}

/** Correo recortado y en minúsculas */
export function email(message: string) {
  return z.string(message).trim().toLowerCase().pipe(z.email(message));
}

/** `YYYY-MM-DD` que además existe en el calendario (no `2026-02-30`) */
function isCalendarDay(value: string): boolean {
  if (!isDayKey(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export const day = z.string(REQUIRED).trim().refine(isCalendarDay, DAY_FORMAT);
