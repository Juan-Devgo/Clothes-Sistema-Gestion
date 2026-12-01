import type * as z from 'zod';
import { parseOrThrow } from './validation';

/** Lo que tiene toda entidad guardada */
export interface EntitySnapshot {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface EntityMeta {
  id: string;
  now: Date;
}

/**
 * Base de las entidades: estado inmutable y plano. Cambiar una entidad
 * devuelve otra; la original no se toca.
 */
export abstract class Entity<S extends EntitySnapshot> {
  protected constructor(protected readonly props: Readonly<S>) {}

  get id(): string {
    return this.props.id;
  }

  toSnapshot(): S {
    return { ...this.props };
  }
}

/** Valida la entrada de creación y le agrega id y fechas */
export function newProps<T extends z.ZodType<object>>(schema: T, input: unknown, { id, now }: EntityMeta) {
  const data: z.output<T> = parseOrThrow(schema, input);
  const stamp = now.toISOString();
  return { id, ...data, createdAt: stamp, updatedAt: stamp };
}

/**
 * Valida los cambios y los aplica sobre el estado actual. Solo cambia lo que
 * viene en `changes`: un campo ausente se conserva y uno en `null` se borra.
 */
export function changedProps<S extends EntitySnapshot>(
  current: Readonly<S>,
  schema: z.ZodType,
  changes: object,
  now: Date,
): S {
  const data = parseOrThrow(schema, changes) as Partial<S>;
  const next: S = { ...current, updatedAt: now.toISOString() };

  for (const key of Object.keys(data) as (keyof S)[]) {
    if (Object.hasOwn(changes, key)) next[key] = data[key] as S[keyof S];
  }
  return next;
}
