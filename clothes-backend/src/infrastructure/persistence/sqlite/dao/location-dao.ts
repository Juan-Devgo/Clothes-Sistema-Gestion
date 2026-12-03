import type { Database } from 'bun:sqlite';
import { LOCATION_COLUMNS, type LocationDaoPort, type LocationRow } from '../../shared/dao-ports/location';

const COLUMNS = LOCATION_COLUMNS.join(', ');

/**
 * Acceso a la tabla `locations`. Solo SQL: no conoce entidades ni reglas.
 */
export class LocationDao implements LocationDaoPort {
  constructor(private readonly db: Database) {}

  insert(row: LocationRow): void {
    this.db
      .query(
        `INSERT INTO locations (${COLUMNS})
         VALUES ($id, $name, $label, $description, $created_at, $updated_at)`,
      )
      .run({ ...row });
  }

  update(row: LocationRow): void {
    this.db
      .query(
        `UPDATE locations
            SET name = $name, label = $label, description = $description, updated_at = $updated_at
          WHERE id = $id`,
      )
      .run({
        id: row.id,
        name: row.name,
        label: row.label,
        description: row.description,
        updated_at: row.updated_at,
      });
  }

  exists(id: string): boolean {
    return this.db.query('SELECT 1 FROM locations WHERE id = $id').get({ id }) !== null;
  }

  findById(id: string): LocationRow | null {
    return this.db
      .query<LocationRow, { id: string }>(`SELECT ${COLUMNS} FROM locations WHERE id = $id`)
      .get({ id });
  }

  findAll(): LocationRow[] {
    return this.db
      .query<LocationRow, []>(`SELECT ${COLUMNS} FROM locations ORDER BY label`)
      .all();
  }

  /** Devuelve cuántas filas borró */
  deleteById(id: string): number {
    return this.db.query('DELETE FROM locations WHERE id = $id').run({ id }).changes;
  }
}
