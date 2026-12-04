import type { Database } from 'bun:sqlite';
import { basename, join } from 'node:path';
import { detectImage, MAX_PHOTO_BYTES, type PhotoStorage } from '@/domain/product/photo';
import type { IdGenerator } from '@/domain/shared/ports';
import { UuidV7Generator } from '@/infrastructure/system/uuid-v7-generator';
import { buildImportPlan, IMPORT_TABLES, type ImportPlan, type ImportTable } from './plan';
import { reconcile, storedValueWarnings } from './reconcile';
import { readStrapi } from './strapi-source';
import { countRows, currentPhotoKeys, readCatalog, writePlan, type ImportTarget } from './target';

/**
 * Migración de Strapi a la base nueva
 *
 *   1. Lee lo publicado en Strapi y arma el plan (filas nuevas y avisos).
 *   2. Copia las fotos de los productos con claves nuevas.
 *   3. Reemplaza todos los datos de la base nueva en una transacción y
 *      recalcula cada cuenta con el libro.
 *   4. Borra las fotos de la importación anterior.
 *   5. Concilia contra Strapi.
 *
 * Se puede repetir: cada corrida empieza de cero. La base de Strapi solo se lee.
 */

export interface ImportOptions {
  /** Base de Strapi abierta en solo lectura */
  source: Database;
  /** Base nueva (SQLite o Postgres), ya migrada */
  target: ImportTarget;
  /** `public/uploads` de Strapi */
  uploadsDir: string;
  photos: PhotoStorage;
  ids?: IdGenerator;
  now?: Date;
}

export interface TableReport {
  table: ImportTable;
  /** Registros publicados en Strapi */
  source: number;
  /** Filas en la base nueva */
  imported: number;
}

export interface ImportReport {
  tables: TableReport[];
  warnings: string[];
  /** Vacío cuando todo cuadra */
  differences: string[];
}

/** Copia las fotos y deja su clave en la fila del producto. Devuelve las claves escritas. */
async function copyPhotos(plan: ImportPlan, options: ImportOptions, ids: IdGenerator): Promise<string[]> {
  const written: string[] = [];
  const products = new Map(plan.rows.products.map((row) => [row.id, row]));
  for (const job of plan.photos) {
    const what = `Producto "${job.productName}"`;
    const file = Bun.file(join(options.uploadsDir, basename(job.url)));
    if (!(await file.exists())) {
      plan.warnings.push(`${what}: no se encontró la foto ${job.url}.`);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detectImage(bytes);
    if (!kind || bytes.length > MAX_PHOTO_BYTES) {
      plan.warnings.push(`${what}: la foto ${job.url} no es una imagen aceptada o pasa de 5MB; queda sin foto.`);
      continue;
    }
    const key = `${job.productId}-${ids.next()}.${kind.extension}`;
    await options.photos.save(key, bytes);
    written.push(key);
    products.get(job.productId)!.photo_key = key;
  }
  return written;
}

async function deletePhotos(photos: PhotoStorage, keys: readonly string[], warnings: string[]): Promise<void> {
  for (const key of keys) {
    try {
      await photos.delete(key);
    } catch {
      warnings.push(`No se pudo borrar la foto anterior ${key}; bórrela a mano.`);
    }
  }
}

export async function importFromStrapi(options: ImportOptions): Promise<ImportReport> {
  const ids = options.ids ?? new UuidV7Generator();
  const now = options.now ?? new Date();
  const data = readStrapi(options.source);
  const plan = buildImportPlan(data, ids, await readCatalog(options.target));

  const previous = await currentPhotoKeys(options.target);
  const written = await copyPhotos(plan, options, ids);
  try {
    await writePlan(options.target, plan, now);
  } catch (error) {
    // La base quedó como estaba: las fotos nuevas sobran
    await deletePhotos(options.photos, written, plan.warnings);
    throw error;
  }
  await deletePhotos(options.photos, previous, plan.warnings);

  const tables: TableReport[] = [];
  for (const table of IMPORT_TABLES) {
    tables.push({ table, source: plan.sources[table], imported: await countRows(options.target, table) });
  }
  return {
    tables,
    warnings: [...plan.warnings, ...storedValueWarnings(data)],
    differences: await reconcile(data, options.target),
  };
}
