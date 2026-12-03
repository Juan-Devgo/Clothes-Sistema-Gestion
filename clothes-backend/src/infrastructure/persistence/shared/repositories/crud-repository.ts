import type { Entity, EntitySnapshot } from '@/domain/shared/entity';
import { toPage, type ListQuery, type Page } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Bindings, CrudDaoPort } from '../dao-ports/table';
import type { Awaitable, StatementRunner } from '../statement-runner';

/** Cómo pasa un módulo entre entidades, filas y vistas */
export interface RowMapping<E, Row, VRow, V> {
  toRow(entity: E): Row;
  /** Puede leer algo más del DAO (p. ej. los productos de una promoción) */
  toEntity(row: Row): Awaitable<E>;
  toView(row: VRow): V;
}

/**
 * Repositorio de un módulo con listado sobre su tabla y su vista, para
 * cualquier motor: traduce entre entidades y filas; los errores los traduce el
 * `StatementRunner` del adaptador. No escribe SQL.
 */
export class DaoCrudRepository<
  E extends Entity<EntitySnapshot>,
  V,
  Row extends { id: string },
  VRow,
  F extends string,
  S extends string,
> implements CrudRepository<E, V, ListQuery<F, S>>, BulkRepository<E> {
  constructor(
    private readonly dao: CrudDaoPort<Row, VRow, F, S>,
    protected readonly mapping: RowMapping<E, Row, VRow, V>,
    protected readonly db: StatementRunner,
    /** Parámetros extra que usa la vista al listar (p. ej. la fecha de hoy) */
    private readonly listParams: () => Bindings = () => ({}),
  ) {}

  save(entity: E): Promise<void> {
    const row = this.mapping.toRow(entity);
    return this.db.run(() => this.dao.table.upsert(row));
  }

  findById(id: string): Promise<E | null> {
    return this.db.run(async () => {
      const row = await this.dao.table.findById(id);
      return row ? await this.mapping.toEntity(row) : null;
    });
  }

  findView(id: string): Promise<V | null> {
    return this.db.run(async () => {
      const row = await this.dao.view.findById(id);
      return row ? this.mapping.toView(row) : null;
    });
  }

  list(query: ListQuery<F, S>): Promise<Page<V>> {
    return this.db.run(async () => {
      const { rows, total } = await this.dao.view.page(query, this.listParams());
      return toPage(
        rows.map((row) => this.mapping.toView(row)),
        total,
        query,
      );
    });
  }

  delete(id: string): Promise<boolean> {
    return this.db.run(async () => (await this.dao.table.deleteById(id)) > 0);
  }

  count(): Promise<number> {
    return this.db.run(() => this.dao.table.count());
  }

  findAll(ids?: readonly string[]): Promise<E[]> {
    return this.db.run(async () => {
      const entities: E[] = [];
      // Una a una: dentro de una transacción de la Data API las sentencias no van en paralelo
      for (const row of await this.dao.table.findAll(ids)) entities.push(await this.mapping.toEntity(row));
      return entities;
    });
  }

  deleteMany(ids: readonly string[]): Promise<number> {
    return this.db.run(() => this.dao.table.deleteByIds(ids));
  }

  deleteAll(): Promise<number> {
    return this.db.run(() => this.dao.table.deleteAll());
  }
}
