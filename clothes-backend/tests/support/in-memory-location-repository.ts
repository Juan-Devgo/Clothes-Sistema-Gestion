import { Location } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import { DuplicateKeyError } from '@/domain/shared/errors';

/** Doble de prueba del contrato: mismas reglas que el repositorio de SQLite */
export class InMemoryLocationRepository implements LocationRepository {
  private readonly rows = new Map<string, ReturnType<Location['toSnapshot']>>();

  async save(location: Location): Promise<void> {
    const snapshot = location.toSnapshot();

    for (const other of this.rows.values()) {
      if (other.id === snapshot.id) continue;
      if (other.name === snapshot.name) throw new DuplicateKeyError(['name']);
      if (other.label === snapshot.label) throw new DuplicateKeyError(['label']);
    }

    this.rows.set(snapshot.id, snapshot);
  }

  async findById(id: string): Promise<Location | null> {
    const snapshot = this.rows.get(id);
    return snapshot ? Location.restore(snapshot) : null;
  }

  async findAll(): Promise<Location[]> {
    return [...this.rows.values()]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((snapshot) => Location.restore(snapshot));
  }

  async delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }
}
