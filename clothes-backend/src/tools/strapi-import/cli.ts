import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadEnv } from '@/config/env';
import type { PhotoStorage } from '@/domain/product/photo';
import { openDatabase } from '@/infrastructure/persistence/sqlite/database';
import { migrate } from '@/infrastructure/persistence/sqlite/migrator';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';
import { importFromStrapi, type ImportReport } from './import-from-strapi';

/**
 * `bun run db:import-strapi -- --source <copia de data.db> [--uploads <dir>] [--dry]`
 *
 * Reemplaza todos los datos de `DATABASE_PATH` (usuarios incluidos) por los de
 * Strapi y copia las fotos a `PHOTOS_DIR`. Con `--dry` hace todo sobre una base
 * en memoria: muestra el reporte y la conciliación sin escribir nada.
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
  databasePath: string;
  photosDir: string;
  log: (line: string) => void;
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
    const target = openDatabase(args.dry ? ':memory:' : deps.databasePath);
    migrate(target);
    try {
      if (!args.dry) deps.log(`Se reemplazan todos los datos de ${deps.databasePath}.`);
      const report = await importFromStrapi({
        source,
        target,
        uploadsDir: args.uploads,
        photos: args.dry ? dryPhotos : new FilesystemPhotoStorage(deps.photosDir),
      });
      printReport(report, deps.log);
      if (args.dry) deps.log('Modo de prueba: no se escribió nada.');
      return report.differences.length === 0 ? 0 : 1;
    } finally {
      source.close();
      target.close();
    }
  } catch (error) {
    deps.log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  const env = loadEnv();
  const code = await runImport(Bun.argv.slice(2), {
    databasePath: env.DATABASE_PATH,
    photosDir: env.PHOTOS_DIR,
    log: (line) => console.log(line),
  });
  process.exit(code);
}
