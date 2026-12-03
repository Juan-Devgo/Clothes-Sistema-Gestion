import { LOCATION_COLUMNS, type LocationDaoPort, type LocationRow } from '../../shared/dao-ports/location';
import type { PostgresDatabase } from '../postgres-database';

const COLUMNS = LOCATION_COLUMNS.join(', ');

/** Acceso a la tabla `locations`. Solo SQL: no conoce entidades ni reglas. */
export class LocationDao implements LocationDaoPort {
  constructor(private readonly db: PostgresDatabase) {}

  async insert(row: LocationRow): Promise<void> {
    await this.db.run(
      `INSERT INTO locations (${COLUMNS})
       VALUES (:id, :name, :label, :description, :created_at, :updated_at)`,
      { ...row },
    );
  }

  async update(row: LocationRow): Promise<void> {
    await this.db.run(
      `UPDATE locations
          SET name = :name, label = :label, description = :description, updated_at = :updated_at
        WHERE id = :id`,
      { id: row.id, name: row.name, label: row.label, description: row.description, updated_at: row.updated_at },
    );
  }

  async exists(id: string): Promise<boolean> {
    return (await this.db.get('SELECT 1 AS found FROM locations WHERE id = :id', { id })) !== null;
  }

  findById(id: string): Promise<LocationRow | null> {
    return this.db.get<LocationRow>(`SELECT ${COLUMNS} FROM locations WHERE id = :id`, { id });
  }

  findAll(): Promise<LocationRow[]> {
    return this.db.all<LocationRow>(`SELECT ${COLUMNS} FROM locations ORDER BY label`);
  }

  /** Devuelve cuántas filas borró */
  deleteById(id: string): Promise<number> {
    return this.db.run('DELETE FROM locations WHERE id = :id', { id });
  }
}
