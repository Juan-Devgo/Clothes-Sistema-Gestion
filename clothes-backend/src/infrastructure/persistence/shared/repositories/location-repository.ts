import { Location, type LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import type { LocationDaoPort, LocationRow } from '../dao-ports/location';
import type { StatementRunner } from '../statement-runner';

export function locationToRow(snapshot: LocationSnapshot): LocationRow {
  return {
    id: snapshot.id,
    name: snapshot.name,
    label: snapshot.label,
    description: snapshot.description,
    created_at: snapshot.createdAt,
    updated_at: snapshot.updatedAt,
  };
}

export function locationFromRow(row: LocationRow): Location {
  return Location.restore({
    id: row.id,
    name: row.name,
    label: row.label,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/**
 * Implementa el contrato del dominio sobre el DAO: traduce entre entidades y
 * filas. Los errores del motor los traduce el `StatementRunner`. No escribe SQL.
 */
export class DaoLocationRepository implements LocationRepository {
  constructor(
    private readonly dao: LocationDaoPort,
    private readonly db: StatementRunner,
  ) {}

  save(location: Location): Promise<void> {
    const row = locationToRow(location.toSnapshot());
    return this.db.run(async () => {
      if (await this.dao.exists(row.id)) await this.dao.update(row);
      else await this.dao.insert(row);
    });
  }

  findById(id: string): Promise<Location | null> {
    return this.db.run(async () => {
      const row = await this.dao.findById(id);
      return row ? locationFromRow(row) : null;
    });
  }

  findAll(): Promise<Location[]> {
    return this.db.run(async () => (await this.dao.findAll()).map(locationFromRow));
  }

  delete(id: string): Promise<boolean> {
    return this.db.run(async () => (await this.dao.deleteById(id)) > 0);
  }
}
