/**
 * Una migración del esquema. El SQL viene incrustado en el código (importado
 * como texto), así que corre igual en desarrollo, en los tests y empaquetado
 * (Lambda), sin leer archivos.
 */
export interface Migration {
  /** Nombre del archivo, p. ej. `0001_init.sql`; su orden alfabético es el de aplicación */
  name: string;
  sql: string;
}

/**
 * Comprueba que la lista esté en orden de aplicación y sin nombres repetidos:
 * una migración registrada fuera de lugar se aplicaría antes que otra más vieja.
 */
export function migrationList(migrations: Migration[]): readonly Migration[] {
  for (let index = 1; index < migrations.length; index += 1) {
    const previous = migrations[index - 1]?.name ?? '';
    const current = migrations[index]?.name ?? '';
    if (previous.localeCompare(current) >= 0) {
      throw new Error(`Migraciones fuera de orden o repetidas: ${previous} antes de ${current}`);
    }
  }
  return Object.freeze([...migrations]);
}
