/**
 * `bun run build:lambda [-- --arch=arm64|x64]`: compila la API para Lambda con
 * runtime propio (`provided.al2023`). El resultado es un solo ejecutable
 * `bootstrap` (Bun incluido; el SQL de las migraciones va incrustado) dentro de
 * `dist/lambda/clothes-backend-lambda-<arch>.zip`, listo para subir.
 * Por defecto arm64 (Graviton); x64 sirve para probarlo en una máquina x86.
 */
import { chmod, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { $ } from 'bun';

const TARGETS = { arm64: 'bun-linux-arm64', x64: 'bun-linux-x64' } as const;
type Arch = keyof typeof TARGETS;

const ROOT = join(import.meta.dir, '..');
const ENTRY = join(ROOT, 'src/lambda/runtime-main.ts');

const { values } = parseArgs({ args: Bun.argv.slice(2), options: { arch: { type: 'string', default: 'arm64' } } });
const arch = values.arch;
if (arch !== 'arm64' && arch !== 'x64') {
  console.error(`Arquitectura desconocida: ${arch}. Use arm64 o x64.`);
  process.exit(1);
}

const outDir = join(ROOT, 'dist/lambda', arch);
const binary = join(outDir, 'bootstrap');
const zipPath = join(ROOT, 'dist/lambda', `clothes-backend-lambda-${arch}.zip`);

await rm(outDir, { recursive: true, force: true });
await rm(zipPath, { force: true });
await mkdir(outDir, { recursive: true });

const result = await Bun.build({
  entrypoints: [ENTRY],
  compile: {
    target: TARGETS[arch as Arch],
    outfile: binary,
    // En Lambda la configuración viene solo de las variables de la función
    autoloadDotenv: false,
    autoloadBunfig: false,
  },
  minify: true,
  // Menos trabajo de análisis en el arranque en frío. Exige CommonJS: nada de
  // `await` en el nivel superior en lo que importa `runtime-main.ts`
  format: 'cjs',
  bytecode: true,
  // Las pilas de error en CloudWatch apuntan al código fuente
  sourcemap: 'linked',
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

await chmod(binary, 0o755);
// -j: sin carpetas (bootstrap en la raíz, donde Lambda lo busca); -X: sin metadatos extra
await $`zip -j -X -9 -q ${zipPath} ${binary}`;

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
console.log(`Bun ${Bun.version}, linux-${arch}`);
console.log(`${binary}: ${megabytes(Bun.file(binary).size)}`);
console.log(`${zipPath}: ${megabytes(Bun.file(zipPath).size)}`);
