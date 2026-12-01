import { Location, type LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import type { LocationDao, LocationRow } from '../dao/location-dao';
import { translateConstraintViolation } from '../sqlite-errors';

function toRow(snapshot: LocationSnapshot): LocationRow {
  return {
    id: snapshot.id,
    name: snapshot.name,
    label: snapshot.label,
    description: snapshot.description,
    created_at: snapshot.createdAt,
    updated_at: snapshot.updatedAt,
  };
}

function toEntity(row: LocationRow): Location {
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
 * filas, y entre errores de SQLite y errores del dominio. No escribe SQL.
 */
export class SqliteLocationRepository implements LocationRepository {
  constructor(private readonly dao: LocationDao) {}

  save(location: Location): void {
    const row = toRow(location.toSnapshot());

    translateConstraintViolation(() => {
      if (this.dao.exists(row.id)) this.dao.update(row);
      else this.dao.insert(row);
    });
  }

  findById(id: string): Location | null {
    const row = this.dao.findById(id);
    return row ? toEntity(row) : null;
  }

  findAll(): Location[] {
    return this.dao.findAll().map(toEntity);
  }

  delete(id: string): boolean {
    return this.dao.deleteById(id) > 0;
  }
}
