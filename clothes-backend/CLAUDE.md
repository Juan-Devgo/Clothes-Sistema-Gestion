
## Arquitectura (obligatoria)

Backend de clothes, migrado desde Next.js + Strapi. Capas, de adentro hacia afuera:

1. `src/domain/` — entidades, reglas puras (`ledger/`, `pricing/`) y **contratos**
   (`*-repository.ts`, `shared/ports.ts`). No importa nada de `infrastructure/`, `application/` ni `api/`.
2. `src/application/` — casos de uso (una clase por caso, método `execute`). Dependen solo de los
   contratos del dominio y devuelven snapshots planos, nunca entidades.
3. `src/infrastructure/persistence/sqlite/`
   - `dao/` — **solo SQL** sobre `bun:sqlite`; trabaja con filas (`snake_case`).
   - `repositories/` — implementan los contratos del dominio usando DAOs: mapean fila ↔ entidad
     y traducen errores de SQLite a errores del dominio. **No escriben SQL.** Exponen
     `save()` (inserta o actualiza), `findById()`, `findAll()`, `delete()`…
4. `src/api/` — Hono. Solo valida la forma del JSON, llama a casos de uso y mapea errores a HTTP.
5. `src/container.ts` — raíz de composición; único lugar que instancia implementaciones.

Reglas:
- Contratos de repositorio **síncronos** (bun:sqlite lo es). Atomicidad con `TransactionRunner`;
  nada asíncrono (correo, archivos) dentro de una transacción.
- Dinero en enteros de unidades mínimas (`_minor`). COP redondea a pesos, USD a centavos.
- **Solo COP por ahora.** `ENABLED_CURRENCIES` (`domain/shared/money.ts`) vale `['COP']`; los datos
  se asumen en COP. El soporte de USD se conserva desactivado: no borrarlo. Las entradas de moneda
  usan `currencyInput()` (COP por defecto, rechaza las no habilitadas).
- **Borrar una venta borra sus pagos** (`account_payments.sale_id … ON DELETE CASCADE`, migración
  `0002`). La UI debe advertir antes de confirmar que se eliminarán los pagos asociados.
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
- **Panel de control:** las cifras se agregan en SQL (`dao/dashboard-dao.ts`); el dominio
  (`domain/dashboard/`) solo arma la ventana, las cubetas y las etiquetas. La deuda sale del libro.
  `tests/support/legacy-dashboard.ts` es la acción vieja portada como oráculo: toda cifra nueva o
  cambiada debe seguir coincidiendo con ella en cada rango.
- Mensajes al usuario en español, iguales a los de la app anterior cuando existían.
- Tests primero (`bun test`), por capa: `tests/domain`, `tests/application`, `tests/infrastructure`
  (SQLite `:memory:`), `tests/api` (`app.request`). Los tests de aplicación de los módulos con listado
  usan el contenedor real sobre `:memory:` (`createTestContainer`), no dobles: así prueban también la
  transacción y la traducción de restricciones.
- **Módulos con listado** (proveedores, insumos, clientes, eventos) usan las piezas genéricas; un
  módulo nuevo debe reutilizarlas en vez de copiar código:
  - dominio: `Entity`, `newProps`/`changedProps` (`shared/entity.ts`), campos en `shared/fields.ts`,
    `listSpec` + `parseListQuery` + `toPage` (`shared/list-query.ts`), `CrudRepository`/`BulkRepository`.
  - aplicación: `crudUseCases` (`application/shared/crud.ts`), `bulkUseCases` (`shared/bulk.ts`),
    `saveErrors`/`deleteErrors` (`shared/errors.ts`) para traducir `DuplicateKeyError` → 409 y
    `ForeignKeyError` → error del campo (422) o conflicto al borrar (409).
  - infraestructura: `Table` (upsert por id, `json_each` para listas de ids, borrados contados con
    `RETURNING` porque `changes` suma las cascadas) y `View` (búsqueda LIKE escapada, orden NOCASE,
    desempate por `id`) en `dao/`; `SqliteCrudRepository` en `repositories/`.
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
- Esquema por migraciones SQL numeradas en `src/infrastructure/persistence/sqlite/migrations/`;
  nunca editar una ya aplicada, agregar una nueva.
- `src/tools/strapi-import/` (`bun run db:import-strapi`): migración de una sola vez desde Strapi;
  fuera de las capas a propósito (SQL directo, conserva fechas y `legacy_document_id`). Reemplaza
  todos los datos de la base destino, usuarios incluidos: nunca correrla contra `data/clothes.db` sin
  avisar. Probar con `--dry` o contra una base de prueba. Tests en `tests/tools/strapi-import.test.ts`
  con `tests/support/strapi-fixture.ts`; nunca usar la base real de Strapi, solo copias.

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
