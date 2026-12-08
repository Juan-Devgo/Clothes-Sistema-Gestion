
## Arquitectura (obligatoria)

Backend de clothes, migrado desde Next.js + Strapi. Capas, de adentro hacia afuera:

1. `src/domain/` — entidades, reglas puras (`ledger/`, `pricing/`) y **contratos**
   (`*-repository.ts`, `shared/ports.ts`). No importa nada de `infrastructure/`, `application/` ni `api/`.
2. `src/application/` — casos de uso (una clase por caso, método `execute`). Dependen solo de los
   contratos del dominio y devuelven snapshots planos, nunca entidades.
3. `src/infrastructure/persistence/` — dos motores con los mismos repositorios:
   - `shared/dao-ports/` — filas (`snake_case`), columnas y la interfaz de cada DAO.
   - `shared/repositories/` — implementan los contratos del dominio sobre esas interfaces (comunes
     a los motores): mapean fila ↔ entidad. **No escriben SQL.** Exponen `save()` (inserta o
     actualiza), `findById()`, `findAll()`, `delete()`… Toda llamada a un DAO pasa por un
     `StatementRunner` del motor, que traduce sus errores a errores del dominio.
   - `shared/views.ts` — SQL de vistas que se escribe igual en los dos motores.
   - `sqlite/` — `dao/` (**solo SQL**, `bun:sqlite`), `sqlite-errors.ts`, `SqliteStatementRunner`,
     `createSqlitePersistence({ db, clock })`.
   - `postgres/` — `dao/` (**solo SQL**, mismas filas, orden y desempates que SQLite),
     `client/` (`SqlClient`: `DataApiClient` para Aurora por la RDS Data API, `BunSqlClient` para
     una URL), `postgres-errors.ts` (SQLSTATE `23505`/`23503`, de `Bun.sql` o del mensaje de la
     Data API), `createPostgresPersistence({ client, clock })`.
   - Las dos fábricas devuelven `Persistence` (`shared/persistence.ts`): repositorios + `tx` + `migrate()`.
   - `src/infrastructure/storage/` — `PhotoStorage`: `FilesystemPhotoStorage` (carpeta) y
     `S3PhotoStorage` (`Bun.S3Client`, prefijo opcional, tipo de contenido por la extensión). Las dos
     validan la clave con `checkedPhotoKey` (`photo-key.ts`); un almacén nuevo debe usarla.
4. `src/api/` — Hono. Solo valida la forma del JSON, llama a casos de uso y mapea errores a HTTP.
5. `src/container.ts` — raíz de composición; único lugar que instancia casos de uso y adaptadores.
   `src/infrastructure/create-infrastructure.ts` es el único que elige y crea la persistencia y el
   almacén de fotos según el entorno (`createInfrastructure(env, clock)`), sin migrar.
   `src/bootstrap.ts` (`createConfiguredApp(env, { secureCookies? })` → `{ app, persistence }`) es el
   único armado completo: infraestructura, `migrate()` si `RUN_MIGRATIONS_ON_START`, correo,
   contenedor y app. Lo usan las dos entradas: `src/main.ts` (`Bun.serve`, local) y `src/lambda.ts`
   (`createHandler()`). `src/migrate.ts` (`bun run db:migrate`) migra el motor que elijan las mismas
   variables (SQLite o Postgres).
6. `src/config/env.ts` — variables validadas con zod (mensajes en español). `PERSISTENCE=sqlite|postgres`
   (`sqlite` por defecto, `DATABASE_PATH`; `postgres` exige `POSTGRES_CLIENT=data-api|url`: `AURORA_*` +
   `AWS_REGION`, o `POSTGRES_URL`) y `STORAGE=filesystem|s3` (`filesystem` por defecto, `PHOTOS_DIR`;
   `s3` exige `S3_BUCKET` y `AWS_REGION` salvo con `S3_ENDPOINT`; `S3_PREFIX` opcional). Lo que falta
   para la opción elegida falla al arrancar; `loadEnv` lo entrega armado en `env.persistence` y
   `env.storage`. Credenciales de AWS solo del entorno o del rol de Lambda, nunca en el código.
   Toda variable nueva va en `.env.example` sin valores reales.
7. `src/lambda/` — despliegue en Lambda (runtime propio `provided.al2023`, arm64) detrás de CloudFront:
   - `lambda-handler.ts`: `createLambdaHandler({ app, persistence })` con `@hono/aws-lambda` (eventos
     v2 de la URL de la función: cuerpos en base64, `cookies` ↔ `Set-Cookie`, respuestas binarias en
     base64) y la acción directa `{"action":"migrate"}`.
   - `runtime-api.ts`: cliente mínimo de la Runtime API (`next`, respuesta, error de invocación y de
     arranque); `runtime-main.ts` es el programa `bootstrap`. Sin `await` en el nivel superior en lo
     que importa (el bytecode exige CommonJS). Probado contra `tests/support/fake-lambda-runtime.ts`.
   - `bun run build:lambda [-- --arch=x64]` (`scripts/build-lambda.ts`): `bun build --compile` →
     `dist/lambda/clothes-backend-lambda-<arch>.zip` con un solo `bootstrap`. `bun run smoke:lambda`
     lo prueba sin AWS (Runtime API falsa; `--docker=<imagen>` dentro de Amazon Linux 2023).
   - `ORIGIN_VERIFY_SECRET` (+ `ORIGIN_VERIFY_HEADER`): middleware `api/middleware/origin-verify.ts`,
     primero de todo (también `/health`), 403 sin la cabecera de CloudFront; comparación en tiempo
     constante. Solo se activa con el secreto; en Lambda es obligatorio.
   - Infraestructura (Terraform: CloudFront, S3, Aurora con Data API, SES) y `deploy.sh` en `../infra/`;
     toda variable nueva de la función se agrega también en `infra/lambda.tf`.
   - La URL de la función limita petición y respuesta a 6 MB (las fotos viajan en base64): por eso
     `MAX_PHOTO_BYTES` es 4 MB. Nada en segundo plano tras responder (Lambda congela el proceso):
     correos y borrados de fotos se esperan antes de devolver.

Reglas:
- Contratos de repositorio **asíncronos**: todo método devuelve `Promise` (un motor remoto como
  Postgres lo exige) y los casos de uso hacen `await` de cada llamada, también dentro de un
  `try`/`guarded` que traduzca errores (sin `await`, el rechazo no pasa por el `catch`). Nada de
  `.map(repo.x)` sin esperar ni de `if (repo.find(...))`: una promesa siempre es verdadera.
  Atomicidad con `TransactionRunner.run(async () => …)`: la transacción pertenece al contexto
  asíncrono (`AsyncLocalStorage`) de quien la abre, así que lo que el trabajo espera participa y lo
  de otras peticiones no. Dentro solo repositorios y cálculos: nada de correo, archivos ni llamadas
  externas. Un `run` anidado solo ejecuta el trabajo. La pieza común y sin motor es
  `infrastructure/persistence/transaction-scope.ts` (`TransactionScope` + `TransactionDriver`).
  SQLite (una conexión) usa `SqliteGate` (`sqlite/sqlite-gate.ts`), **una por conexión**: serializa
  las transacciones y `SqliteStatementRunner` pasa cada llamada de un repositorio por
  `gate.statement(...)`, que espera si hay una transacción ajena abierta y sostiene el turno mientras
  el trabajo (también asíncrono) corre. Postgres no serializa: cada transacción es su propia sesión
  (`transactionId` de la Data API o conexión reservada de `Bun.sql`) y cada consulta del DAO toma la
  del contexto. Con la Data API, dentro de una transacción las consultas van en serie (nada de
  `Promise.all`).
  Lo que se lee y luego se gasta (p. ej. un código de un solo uso) se gasta con una escritura
  condicionada y atómica (`AuthCodeRepository.spend`: `UPDATE … WHERE used_at IS NULL` y cuenta
  filas), no leyendo y luego escribiendo.
- Dinero en enteros de unidades mínimas (`_minor`). COP redondea a pesos, USD a centavos.
- **Solo COP por ahora.** `ENABLED_CURRENCIES` (`domain/shared/money.ts`) vale `['COP']`; los datos
  se asumen en COP. El soporte de USD se conserva desactivado: no borrarlo. Las entradas de moneda
  usan `currencyInput()` (COP por defecto, rechaza las no habilitadas).
- **Borrar una venta borra sus pagos** (`account_payments.sale_id … ON DELETE CASCADE`, migración
  `0002`). La UI debe advertir antes de confirmar que se eliminarán los pagos asociados.
- **Método de pago de la venta opcional** (`sales.method` admite `NULL`: SQLite `0003`, Postgres
  `0002`): solo es obligatorio si algún producto queda `PAID` (`saleNeedsMethod`), al crear y al
  editar; `null` o `''` lo quita. Los abonos siempre llevan método. El panel agrupa las ventas sin
  método como «Sin método» (`code: null`).
- **Auth:** toda `/api/*` exige sesión salvo `PUBLIC_AUTH_PATHS` (`api/routes/auth.ts`); una ruta
  nueva nace protegida. Cookie `clothes_session` HttpOnly + SameSite=Lax; en BD solo el SHA-256
  del token y de los códigos. Contraseñas argon2id (`Bun.password`); los bcrypt de Strapi se
  verifican y se rehashean al entrar. Los cuerpos deben ser `application/json` (415 si no).
- La sesión validada está en `c.var.auth` (`AuthContext`); los casos de uso que la necesitan la
  reciben como primer argumento.
- El precio de un detalle de venta se fija al vender (`unit_price_minor`), no se recalcula.
  Todo detalle nuevo se precia con `priceDetails` (`application/sale/price-details.ts`).
- **Libro de la cuenta:** todo caso de uso que toque ventas, detalles o abonos escribe con
  `SaleRepository` y termina con `ledger.sync(account, now)` en la misma transacción; los estados de
  venta y cuenta nunca se escriben a mano. Las dependencias comunes están en `MovementDeps`
  (`application/sale/movement-deps.ts`).
- Fechas de vigencia: `YYYY-MM-DD` evaluadas en `America/Bogota`. En SQL se pasa a hora local con
  `BUSINESS_UTC_OFFSET_MINUTES` (Colombia no tiene horario de verano).
- **Panel de control:** las cifras se agregan en SQL (`dao/dashboard-dao.ts` de cada motor); el dominio
  (`domain/dashboard/`) solo arma la ventana, las cubetas y las etiquetas. La deuda sale del libro.
  `tests/support/legacy-dashboard.ts` es la acción vieja portada como oráculo: toda cifra nueva o
  cambiada debe seguir coincidiendo con ella en cada rango.
- Mensajes al usuario en español, iguales a los de la app anterior cuando existían.
- Tests primero (`bun test`), por capa: `tests/domain`, `tests/application`, `tests/infrastructure`,
  `tests/api` (`app.request`, SQLite `:memory:`). Los tests de persistencia y los de aplicación que
  usan el contenedor real (`useTestContainer`/`createTestContainer`, no dobles: prueban también la
  transacción y la traducción de restricciones) corren por motor con `describeEachEngine`
  (`tests/support/engines.ts`): SQLite siempre; Postgres solo con `POSTGRES_TEST_URL` (un esquema
  propio por base de prueba, que se borra). El SQL de prueba usa `db.query` con `:nombre` y debe
  valer en los dos motores. La prueba de humo de la Data API
  (`tests/infrastructure/postgres/data-api-smoke.test.ts`) solo corre con `AURORA_TEST_*`; ver
  `.env.example`. `S3PhotoStorage` se prueba con un doble del cliente y con `Bun.S3Client` contra un
  S3 falso local (`tests/support/fake-s3.ts`); contra un bucket real solo con `S3_TEST_BUCKET`
  (prefijo aleatorio que se borra). Lo propio de un motor (PRAGMA, la puerta de SQLite) va en tests de ese motor.
- **Módulos con listado** (proveedores, insumos, clientes, eventos) usan las piezas genéricas; un
  módulo nuevo debe reutilizarlas en vez de copiar código:
  - dominio: `Entity`, `newProps`/`changedProps` (`shared/entity.ts`), campos en `shared/fields.ts`,
    `listSpec` + `parseListQuery` + `toPage` (`shared/list-query.ts`), `CrudRepository`/`BulkRepository`.
  - aplicación: `crudUseCases` (`application/shared/crud.ts`), `bulkUseCases` (`shared/bulk.ts`),
    `saveErrors`/`deleteErrors` (`shared/errors.ts`) para traducir `DuplicateKeyError` → 409 y
    `ForeignKeyError` → error del campo (422) o conflicto al borrar (409).
  - infraestructura: `Table` (upsert por id, listas de ids como JSON —`json_each` en SQLite,
    `jsonb_array_elements_text` en Postgres—, borrados contados sin cascadas) y `View` (búsqueda
    LIKE/ILIKE escapada, orden sin mayúsculas, desempate por `id`) en `dao/` de cada motor;
    `DaoCrudRepository` en `shared/repositories/`. En Postgres el orden sin mayúsculas es `nocase()`
    y todo orden por una columna con `NULL` usa `ordered()` (los `NULL` donde los pone SQLite).
  - API: `resourceRoutes` (`api/routes/crud.ts`); las rutas propias van en `extra`, antes de `/:id`.
- Contrato de listado (igual al de `clothes-frontend/src/lib/table-search.ts`): `page`, `pageSize`
  (máx. 100), `search`, `fields` (separados por coma), `sort`, `dir` → `{ data, total, page,
  pageSize, pageCount }`. Campo de búsqueda u orden no permitido → 422.
- Operaciones masivas: todo o nada en una transacción. La carga valida todas las filas antes de
  escribir (errores `rows.<índice desde 0>.<campo>`); `replace` exige `confirm` = total actual.
- Archivos (fotos) fuera de la base y nunca dentro de una transacción: se escribe el archivo, luego
  la fila; los archivos de lo borrado se limpian con `onDeleted` del módulo, después del borrado.
- Crear un cliente abre su cuenta (FREE, COP) en la misma transacción. No se borra un cliente con
  ventas (409); sin ventas se borra con su cuenta.
- Esquema por migraciones SQL numeradas en `sqlite/migrations/` y `postgres/migrations/`; nunca
  editar una ya aplicada, agregar una nueva **en los dos motores** con el mismo efecto y registrarla
  en el `migrations/index.ts` de cada motor (importada `with { type: 'text' }`: el SQL va incrustado
  en el código y en el ejecutable, sin leer archivos; un test exige que la lista y la carpeta coincidan). En Postgres:
  cada sentencia va después de una línea `-- statement` (la Data API ejecuta una por llamada), texto
  `COLLATE "C"`, enteros `BIGINT`, restricciones únicas con nombre `"tabla.col1,col2"` (así
  `DuplicateKeyError` trae los campos) y sin mayúsculas con índice único sobre `lower(col)`. Cada
  migración corre en su transacción con un candado (`pg_advisory_xact_lock`). En SQLite, cambiar una
  columna exige reconstruir la tabla (crear `_new`, copiar, `DROP`, renombrar y recrear índices): el
  migrador apaga `foreign_keys` mientras migra (si no, el `DROP` borraría en cascada a las hijas) y
  cada migración pasa `PRAGMA foreign_key_check` antes de confirmar.
- `src/tools/strapi-import/` (`bun run db:import-strapi`): migración de una sola vez desde Strapi;
  fuera de las capas a propósito (SQL directo, conserva fechas y `legacy_document_id`). Escribe en el
  motor y el almacén de fotos que eligen `PERSISTENCE` y `STORAGE` (`openTarget` en `target.ts`:
  `ImportTarget` sobre SQLite o Postgres/Aurora); su SQL usa `:nombre` y vale en los dos motores.
  Reemplaza todos los datos de la base destino, usuarios incluidos: nunca correrla contra
  `data/clothes.db` ni contra Aurora sin avisar. Probar con `--dry` (SQLite en memoria) o contra una
  base de prueba. Tests por motor (`describeEachEngine`) en `tests/tools/strapi-import.test.ts` con
  `tests/support/strapi-fixture.ts`; nunca usar la base real de Strapi, solo copias.

## Bun

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

## Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
