import type { Location } from './location';

/**
 * Contrato de persistencia de ubicaciones. Los casos de uso dependen de esto,
 * nunca de la implementación.
 */
export interface LocationRepository {
  /**
   * Inserta la ubicación si es nueva o la reemplaza si ya existe.
   * @throws DuplicateKeyError si el código o el nombre ya los usa otra.
   */
  save(location: Location): Promise<void>;

  findById(id: string): Promise<Location | null>;

  /** Todas, ordenadas por nombre (`label`) ascendente */
  findAll(): Promise<Location[]>;

  /** `true` si había algo que borrar */
  delete(id: string): Promise<boolean>;
}
