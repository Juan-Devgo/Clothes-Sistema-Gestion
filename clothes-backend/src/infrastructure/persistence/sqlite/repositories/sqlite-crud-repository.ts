import type { Entity, EntitySnapshot } from '@/domain/shared/entity';
import { toPage, type ListQuery, type Page } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Bindings, Table } from '../dao/table';
import type { View } from '../dao/view';
import { translateConstraintViolation } from '../sqlite-errors';

/** Cómo pasa un módulo entre entidades, filas y vistas */
export interface RowMapping<E, Row, VRow, V> {
  toRow(entity: E): Row;
  toEntity(row: Row): E;
  toView(row: VRow): V;
}

/**
 * Repositorio de un módulo con listado sobre su tabla y su vista: traduce
 * entre entidades y filas, y entre errores de SQLite y del dominio. No escribe SQL.
 */
export class SqliteCrudRepository<
  E extends Entity<EntitySnapshot>,
  V,
  Row extends { id: string },
  VRow,
  F extends string,
  S extends string,
> implements CrudRepository<E, V, ListQuery<F, S>>, BulkRepository<E> {
  constructor(
    private readonly dao: { table: Table<Row>; view: View<VRow, F, S> },
    private readonly mapping: RowMapping<E, Row, VRow, V>,
    /** Parámetros extra que usa la vista al listar (p. ej. la fecha de hoy) */
    private readonly listParams: () => Bindings = () => ({}),
  ) {}

  save(entity: E): void {
    const row = this.mapping.toRow(entity);
    translateConstraintViolation(() => this.dao.table.upsert(row));
  }

  findById(id: string): E | null {
    const row = this.dao.table.findById(id);
    return row ? this.mapping.toEntity(row) : null;
  }

  findView(id: string): V | null {
    const row = this.dao.view.findById(id);
    return row ? this.mapping.toView(row) : null;
  }

  list(query: ListQuery<F, S>): Page<V> {
    const { rows, total } = this.dao.view.page(query, this.listParams());
    return toPage(rows.map((row) => this.mapping.toView(row)), total, query);
  }

  delete(id: string): boolean {
    return translateConstraintViolation(() => this.dao.table.deleteById(id)) > 0;
  }

  count(): number {
    return this.dao.table.count();
  }

  findAll(ids?: readonly string[]): E[] {
    return this.dao.table.findAll(ids).map((row) => this.mapping.toEntity(row));
  }

  deleteMany(ids: readonly string[]): number {
    return translateConstraintViolation(() => this.dao.table.deleteByIds(ids));
  }

  deleteAll(): number {
    return translateConstraintViolation(() => this.dao.table.deleteAll());
  }
}
