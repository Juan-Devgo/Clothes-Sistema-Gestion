import type { ListQuery, Page } from './list-query';

/**
 * Contrato común de persistencia de un módulo con listado.
 *
 * `E` es la entidad (lo que se escribe) y `V` su vista de lectura: la entidad
 * con sus relaciones y conteos ya resueltos.
 */
export interface CrudRepository<E, V, Q extends ListQuery> {
  /**
   * Inserta si es nueva o reemplaza si ya existe.
   * @throws DuplicateKeyError si choca con un valor único de otro registro.
   * @throws ForeignKeyError si referencia algo que no existe.
   */
  save(entity: E): Promise<void>;

  findById(id: string): Promise<E | null>;

  findView(id: string): Promise<V | null>;

  list(query: Q): Promise<Page<V>>;

  /**
   * `true` si había algo que borrar.
   * @throws ForeignKeyError si otro registro depende de este.
   */
  delete(id: string): Promise<boolean>;
}

/** Operaciones masivas: carga, exportación y borrado de varios a la vez */
export interface BulkRepository<E> {
  count(): Promise<number>;

  /** Todos, o solo los de `ids`, en el orden de exportación del módulo */
  findAll(ids?: readonly string[]): Promise<E[]>;

  /** Devuelve cuántos borró. @throws ForeignKeyError */
  deleteMany(ids: readonly string[]): Promise<number>;

  /** Devuelve cuántos borró. @throws ForeignKeyError */
  deleteAll(): Promise<number>;
}
