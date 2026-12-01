import type { Entity, EntitySnapshot } from '@/domain/shared/entity';
import { ConflictError, ValidationError, type FieldErrors } from '@/domain/shared/errors';
import type { ListQuery } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import { entityOf, insert, type CrudModule, type UseCaseDeps } from './crud';
import { guarded, type ErrorTranslator } from './errors';

/**
 * Operaciones masivas (carga desde Excel, edición y borrado de una selección).
 *
 * Todas son de todo o nada: si una fila falla, no queda ninguna a medias.
 */

export type BulkModule<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery> = CrudModule<E, C, U, V, Q> & {
  repository: CrudRepository<E, V, Q> & BulkRepository<E>;
};

export type ImportMode = 'append' | 'replace';

export interface ImportInput<C> {
  rows: readonly C[];
  /** `replace` borra todo lo que había antes de cargar */
  mode: ImportMode;
  /** Para `replace`: el total actual de registros, como confirmación */
  confirm?: number;
}

export interface ImportResult {
  created: number;
  deleted: number;
}

const ROW_ERRORS = 'Hay filas con errores.';

/** `phone` de la fila 2 → `rows.2.phone` (índice de la lista, desde 0) */
function rowErrors(index: number, errors: FieldErrors): FieldErrors {
  return Object.fromEntries(Object.entries(errors).map(([field, messages]) => [`rows.${index}.${field}`, messages]));
}

/** Ejecuta el trabajo de una fila; su error sale con la fila (desde 1 en el mensaje) */
function atRow<T>(index: number, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof ValidationError) throw new ValidationError(rowErrors(index, error.fieldErrors), ROW_ERRORS);
    if (error instanceof ConflictError) throw new ConflictError(`Fila ${index + 1}: ${error.message}`);
    throw error;
  }
}

/** Construye una entidad por fila y junta los errores de todas antes de escribir */
function buildRows<C, E>(rows: readonly C[], build: (row: C) => E): E[] {
  const errors: FieldErrors = {};
  const entities: E[] = [];

  rows.forEach((row, index) => {
    try {
      entities.push(build(row));
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      Object.assign(errors, rowErrors(index, error.fieldErrors));
    }
  });

  if (Object.keys(errors).length > 0) throw new ValidationError(errors, ROW_ERRORS);
  return entities;
}

function requireIds(ids: readonly string[]): void {
  if (ids.length === 0) throw new ValidationError({ ids: ['No hay registros seleccionados.'] });
}

export class ImportEntities<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery> {
  constructor(
    private readonly module: BulkModule<E, C, U, V, Q>,
    private readonly deps: UseCaseDeps,
  ) {}

  execute({ rows, mode, confirm }: ImportInput<C>): ImportResult {
    if (rows.length === 0) throw new ValidationError({ rows: ['No hay registros para crear.'] });

    const now = this.deps.clock.now();
    const entities = buildRows(rows, (row) => this.module.create(row, { id: this.deps.ids.next(), now }));
    const { repository } = this.module;

    let removed: E[] = [];
    const result = this.deps.tx.run(() => {
      let deleted = 0;
      if (mode === 'replace') {
        const total = repository.count();
        if (confirm !== total) {
          throw new ValidationError({
            confirm: [`Para reemplazar, confirme el total actual de registros (${total}).`],
          });
        }
        if (this.module.onDeleted) removed = repository.findAll();
        deleted = guarded(() => repository.deleteAll(), this.module.deleteErrors);
      }

      entities.forEach((entity, index) => atRow(index, () => insert(this.module, entity, now)));
      return { created: entities.length, deleted };
    });

    if (removed.length > 0) this.module.onDeleted?.(removed);
    return result;
  }
}

export interface UpdateManyInput<U> {
  ids: readonly string[];
  changes: U;
}

/** Aplica los mismos cambios a todos los seleccionados */
export class UpdateMany<E extends Entity<EntitySnapshot>, C, U extends object, V, Q extends ListQuery> {
  constructor(
    private readonly module: BulkModule<E, C, U, V, Q>,
    private readonly deps: UseCaseDeps,
  ) {}

  execute({ ids, changes }: UpdateManyInput<U>): { updated: number } {
    requireIds(ids);
    if (Object.keys(changes).length === 0) {
      throw new ValidationError({ changes: ['No hay cambios para aplicar.'] });
    }

    const now = this.deps.clock.now();
    return this.deps.tx.run(() => {
      for (const id of ids) {
        const updated = this.module.update(entityOf(this.module, id), changes, now);
        guarded(() => this.module.repository.save(updated), this.module.saveErrors);
      }
      return { updated: ids.length };
    });
  }
}

export class DeleteMany<E> {
  constructor(
    private readonly module: {
      repository: Pick<BulkRepository<E>, 'deleteMany' | 'findAll'>;
      deleteErrors?: ErrorTranslator;
      onDeleted?(entities: E[]): void;
    },
  ) {}

  execute(ids: readonly string[]): { deleted: number } {
    requireIds(ids);
    const { repository, onDeleted } = this.module;
    const entities = onDeleted ? repository.findAll(ids) : [];

    const deleted = guarded(() => repository.deleteMany(ids), this.module.deleteErrors);
    if (entities.length > 0) onDeleted?.(entities);
    return { deleted };
  }
}

/** Registros para descargar en Excel: todos o una selección */
export class ExportEntities<S> {
  constructor(private readonly repository: Pick<BulkRepository<Entity<EntitySnapshot>>, 'findAll'>) {}

  execute(ids?: readonly string[]): S[] {
    // Cada entidad devuelve el snapshot de su módulo
    return this.repository.findAll(ids).map((entity) => entity.toSnapshot() as S);
  }
}

export function bulkUseCases<E extends Entity<EntitySnapshot>, C, U extends object, V, Q extends ListQuery>(
  module: BulkModule<E, C, U, V, Q>,
  deps: UseCaseDeps,
) {
  return {
    import: new ImportEntities(module, deps),
    updateMany: new UpdateMany(module, deps),
    deleteMany: new DeleteMany(module),
    export: new ExportEntities<ReturnType<E['toSnapshot']>>(module.repository),
  };
}
