import * as z from 'zod';
import { parseOrThrow } from '@/domain/shared/validation';

/** Estado completo de una ubicación, plano y serializable */
export interface LocationSnapshot {
  id: string;
  /** Código corto en mayúsculas: `AXM` */
  name: string;
  /** Nombre para mostrar: `Armenia, Quindío` */
  label: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLocationInput {
  name: string;
  label: string;
  description?: string | null;
}

export type UpdateLocationInput = Partial<CreateLocationInput>;

// Mismas reglas y mensajes que `clothes/types/location/schemas.ts`
const name = z
  .string('Campo requerido')
  .trim()
  .min(2, 'El código es demasiado corto')
  .max(16, 'El código es demasiado largo')
  .regex(/^[A-Za-z0-9-]+$/, 'El código solo admite letras, números y guiones (ej: AXM)')
  .transform((value) => value.toUpperCase());

const label = z
  .string('Campo requerido')
  .trim()
  .min(2, 'El nombre es demasiado corto')
  .max(128, 'El nombre es demasiado largo');

/** Vacío o ausente → `null` */
const description = z
  .string()
  .trim()
  .max(512, 'La descripción es demasiado larga')
  .nullish()
  .transform((value) => value || null);

const createSchema = z.object({ name, label, description });
const updateSchema = z.object({
  name: name.optional(),
  label: label.optional(),
  description: description.optional(),
});

export class Location {
  private constructor(private readonly props: Readonly<LocationSnapshot>) {}

  static create(input: CreateLocationInput, meta: { id: string; now: Date }): Location {
    const data = parseOrThrow(createSchema, input);
    const now = meta.now.toISOString();

    return new Location({ id: meta.id, ...data, createdAt: now, updatedAt: now });
  }

  /** Reconstruye una ubicación ya guardada; no vuelve a validar */
  static restore(snapshot: LocationSnapshot): Location {
    return new Location({ ...snapshot });
  }

  /** Devuelve una ubicación nueva con los cambios; la original no se toca */
  update(changes: UpdateLocationInput, now: Date): Location {
    const data = parseOrThrow(updateSchema, changes);
    const next: LocationSnapshot = { ...this.props, updatedAt: now.toISOString() };

    if (data.name !== undefined) next.name = data.name;
    if (data.label !== undefined) next.label = data.label;
    if ('description' in changes) next.description = data.description ?? null;

    return new Location(next);
  }

  get id(): string {
    return this.props.id;
  }

  toSnapshot(): LocationSnapshot {
    return { ...this.props };
  }
}
