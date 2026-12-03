import type { Entity, EntityMeta, EntitySnapshot } from '@/domain/shared/entity';
import type { DomainError } from '@/domain/shared/errors';
import type { ListQuery, Page } from '@/domain/shared/list-query';
import type { Clock, IdGenerator, TransactionRunner } from '@/domain/shared/ports';
import type { CrudRepository } from '@/domain/shared/repository';
import { guarded, type ErrorTranslator } from './errors';

/**
 * Lo que un módulo le dice a los casos de uso genéricos: cómo crear y cambiar
 * su entidad, dónde se guarda y qué mensajes da.
 */
export interface CrudModule<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery> {
  repository: CrudRepository<E, V, Q>;
  /** Puede ser asíncrono si valida contra datos de referencia guardados */
  create(input: C, meta: EntityMeta): E | Promise<E>;
  update(entity: E, changes: U, now: Date): E | Promise<E>;
  notFound(): DomainError;
  saveErrors?: ErrorTranslator;
  deleteErrors?: ErrorTranslator;
  /** Lo que se escribe junto con la entidad nueva, en la misma transacción */
  afterCreate?(entity: E, now: Date): Promise<void>;
  /**
   * Limpieza fuera de la base (archivos) una vez que el borrado quedó firme.
   * Si el borrado falla, no se llama.
   */
  onDeleted?(entities: E[]): Promise<void> | void;
}

export interface UseCaseDeps {
  ids: IdGenerator;
  clock: Clock;
  tx: TransactionRunner;
}


/** Vista de lectura de un registro que debe existir */
export async function viewOf<V>(
  module: { repository: { findView(id: string): Promise<V | null> }; notFound(): DomainError },
  id: string,
): Promise<V> {
  const view = await module.repository.findView(id);
  if (!view) throw module.notFound();
  return view;
}

/** Entidad que debe existir */
export async function entityOf<E>(
  module: { repository: { findById(id: string): Promise<E | null> }; notFound(): DomainError },
  id: string,
): Promise<E> {
  const entity = await module.repository.findById(id);
  if (!entity) throw module.notFound();
  return entity;
}

/** Guarda una entidad nueva y lo que la acompaña, de forma atómica */
export async function insert<E extends Entity<EntitySnapshot>>(
  module: Pick<CrudModule<E, never, never, unknown, never>, 'repository' | 'saveErrors' | 'afterCreate'>,
  entity: E,
  now: Date,
): Promise<void> {
  await guarded(async () => {
    await module.repository.save(entity);
    await module.afterCreate?.(entity, now);
  }, module.saveErrors);
}

export class CreateEntity<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery> {
  constructor(
    private readonly module: CrudModule<E, C, U, V, Q>,
    private readonly deps: UseCaseDeps,
  ) {}

  async execute(input: C): Promise<V> {
    const now = this.deps.clock.now();
    const entity = await this.module.create(input, { id: this.deps.ids.next(), now });

    await this.deps.tx.run(() => insert(this.module, entity, now));

    return viewOf(this.module, entity.id);
  }
}

export class UpdateEntity<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery> {
  constructor(
    private readonly module: CrudModule<E, C, U, V, Q>,
    private readonly clock: Clock,
  ) {}

  async execute(id: string, changes: U): Promise<V> {
    const updated = await this.module.update(await entityOf(this.module, id), changes, this.clock.now());

    await guarded(() => this.module.repository.save(updated), this.module.saveErrors);

    return viewOf(this.module, id);
  }
}

export class GetEntity<V> {
  constructor(
    private readonly module: { repository: { findView(id: string): Promise<V | null> }; notFound(): DomainError },
  ) {}

  execute(id: string): Promise<V> {
    return viewOf(this.module, id);
  }
}

export class ListEntities<V, Q extends ListQuery> {
  constructor(private readonly repository: { list(query: Q): Promise<Page<V>> }) {}

  execute(query: Q): Promise<Page<V>> {
    return this.repository.list(query);
  }
}

export class DeleteEntity<E> {
  constructor(
    private readonly module: {
      repository: { delete(id: string): Promise<boolean>; findById(id: string): Promise<E | null> };
      notFound(): DomainError;
      deleteErrors?: ErrorTranslator;
      onDeleted?(entities: E[]): Promise<void> | void;
    },
  ) {}

  async execute(id: string): Promise<void> {
    const { repository, onDeleted } = this.module;
    const entity = onDeleted ? await repository.findById(id) : null;

    const deleted = await guarded(() => repository.delete(id), this.module.deleteErrors);
    if (!deleted) throw this.module.notFound();
    if (entity) await onDeleted?.([entity]);
  }
}

/** Los cinco casos de uso de un módulo con listado */
export function crudUseCases<E extends Entity<EntitySnapshot>, C, U, V, Q extends ListQuery>(
  module: CrudModule<E, C, U, V, Q>,
  deps: UseCaseDeps,
) {
  return {
    list: new ListEntities<V, Q>(module.repository),
    get: new GetEntity<V>(module),
    create: new CreateEntity(module, deps),
    update: new UpdateEntity(module, deps.clock),
    delete: new DeleteEntity(module),
  };
}
