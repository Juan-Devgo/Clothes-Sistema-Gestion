import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadEnv, type PersistenceConfig, type StorageConfig } from '@/config/env';
import type { PhotoStorage } from '@/domain/product/photo';
import { createPhotoStorage } from '@/infrastructure/create-infrastructure';
import { importFromStrapi, type ImportReport } from './import-from-strapi';
import { openTarget } from './target';

/**
 * `bun run db:import-strapi -- --source <copia de data.db> [--uploads <dir>] [--dry]`
 *
 * Reemplaza todos los datos de la base que eligen las mismas variables que la
 * API (`PERSISTENCE`: SQLite en `DATABASE_PATH`, o Postgres/Aurora con
 * `POSTGRES_CLIENT` y `AURORA_*` o `POSTGRES_URL`), usuarios incluidos, y copia
 * las fotos al almacén de `STORAGE` (`PHOTOS_DIR` o el bucket de S3).
 * Con `--dry` hace todo sobre una SQLite en memoria: muestra el reporte y la
 * conciliación sin conectarse a la base destino ni escribir fotos.
 * Termina con código 1 si la conciliación encuentra diferencias.
 */

export interface ImportArgs {
  source: string;
  uploads: string;
  dry: boolean;
}

export function parseImportArgs(argv: readonly string[]): ImportArgs {
  let source: string | undefined;
  let uploads: string | undefined;
  let dry = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--source') source = argv[++i];
    else if (arg === '--uploads') uploads = argv[++i];
    else if (arg === '--dry') dry = true;
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  if (!source) throw new Error('Falta --source <copia de data.db de Strapi>.');
  // Strapi guarda la base en `.tmp/` y las fotos en `public/uploads/`
  return { source, uploads: uploads ?? join(dirname(dirname(source)), 'public', 'uploads'), dry };
}

export interface RunDeps {
  persistence: PersistenceConfig;
  storage: StorageConfig;
  log: (line: string) => void;
}

/** Dónde se escribe, para el aviso (sin credenciales) */
export function describeTarget(persistence: PersistenceConfig, storage: StorageConfig): string {
  let database: string;
  if (persistence.kind === 'sqlite') database = `la base SQLite ${persistence.path}`;
  else if (persistence.client === 'data-api') database = `la base ${persistence.database} de Aurora (Data API)`;
  else {
    const url = new URL(persistence.url);
    database = `la base Postgres ${url.host}${url.pathname}`;
  }
  const photos =
    storage.kind === 'filesystem'
      ? `las fotos de ${storage.dir}`
      : `las fotos de s3://${storage.bucket}/${storage.prefix ?? ''}`;
  return `${database} y ${photos}`;
}

/** En modo de prueba las fotos se leen y validan, pero no se guardan */
const dryPhotos: PhotoStorage = {
  save: async () => undefined,
  read: async () => null,
  delete: async () => undefined,
};

function printReport(report: ImportReport, log: (line: string) => void): void {
  log('Tabla                Strapi  Importados');
  for (const { table, source, imported } of report.tables) {
    log(`${table.padEnd(20)} ${String(source).padStart(6)}  ${String(imported).padStart(10)}`);
  }
  if (report.warnings.length > 0) {
    log(`Avisos (${report.warnings.length}):`);
    for (const warning of report.warnings) log(`  - ${warning}`);
  }
  if (report.differences.length === 0) {
    log('Conciliación: 0 diferencias.');
    return;
  }
  log(`Conciliación: ${report.differences.length} diferencias:`);
  for (const difference of report.differences) log(`  - ${difference}`);
}

export async function runImport(argv: readonly string[], deps: RunDeps): Promise<number> {
  try {
    const args = parseImportArgs(argv);
    if (!existsSync(args.source)) throw new Error(`No existe la base de Strapi: ${args.source}`);

    const source = new Database(args.source, { readonly: true });
    const target = openTarget(args.dry ? { kind: 'sqlite', path: ':memory:' } : deps.persistence);
    try {
      await target.migrate();
      if (!args.dry) deps.log(`Se reemplazan todos los datos de ${describeTarget(deps.persistence, deps.storage)}.`);
      const report = await importFromStrapi({
        source,
        target,
        uploadsDir: args.uploads,
        photos: args.dry ? dryPhotos : createPhotoStorage(deps.storage),
      });
      printReport(report, deps.log);
      if (args.dry) deps.log('Modo de prueba: no se escribió nada.');
      return report.differences.length === 0 ? 0 : 1;
    } finally {
      source.close();
      await target.close();
    }
  } catch (error) {
    deps.log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  const env = loadEnv();
  const code = await runImport(Bun.argv.slice(2), {
    persistence: env.persistence,
    storage: env.storage,
    log: (line) => console.log(line),
  });
  process.exit(code);
}
