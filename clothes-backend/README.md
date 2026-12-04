# clothes-backend

API de clothes sobre Bun, Hono y SQLite (`bun:sqlite`).

```bash
bun install
bun run dev          # API en http://localhost:3001 (aplica migraciones al arrancar)
bun test             # tests
bun run typecheck
bun run db:migrate   # solo migraciones (SQLite o Postgres, según PERSISTENCE)
bun run build:lambda # ejecutable para AWS Lambda (ver abajo)
```

Variables (`.env`, ver `.env.example`):

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `3001` | Puerto de la API |
| `DATABASE_PATH` | `data/clothes.db` | Archivo SQLite (`:memory:` en tests) |
| `PHOTOS_DIR` | `data/photos` | Carpeta de las fotos de productos |
| `SESSION_TTL_HOURS` | `168` | Duración de la sesión |
| `ADMIN_EMAIL` | — | Recibe los códigos que aprueban registros. Obligatoria en producción |
| `SMTP_HOST` | — | Solo el nombre del servidor (sin `smtp://` ni puerto). Sin ella los correos se escriben en la consola. Obligatoria en producción |
| `SMTP_FROM` | `SMTP_USERNAME` si es un correo | Remitente: `correo` o `Nombre <correo>`; un nombre sin correo es un error. Obligatorio con `SMTP_HOST` |
| `SMTP_PORT` | `465` | Puerto SMTP (1–65535) |
| `SMTP_SECURE` | `true` solo en el puerto 465 | TLS directo; con `false` se usa STARTTLS. En 465 debe ser `true` y en 25 y 587 `false` |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | — | Credenciales SMTP, si el servidor las pide. Van juntas |
| `RUN_MIGRATIONS_ON_START` | `true` | Aplicar las migraciones al arrancar. En Lambda, `false` |
| `ORIGIN_VERIFY_HEADER` | `x-origin-verify` | Cabecera secreta que agrega CloudFront |
| `ORIGIN_VERIFY_SECRET` | — | Su valor (≥ 32 caracteres). Sin ella no se verifica; obligatoria en Lambda |

La persistencia (`PERSISTENCE`, Postgres/Aurora) y las fotos en S3 (`STORAGE`) se describen en `.env.example`.

Una variable vacía (`VAR=`) cuenta como no definida. Si alguna es inválida, el servidor no arranca y dice cuál.

En producción (`NODE_ENV=production`) la cookie de sesión se marca `Secure`.

## Despliegue en AWS Lambda

La infraestructura (Terraform) y el script de despliegue están en [`../infra`](../infra/README.md).
CloudFront sirve el frontend (S3) y manda `/api/*` y `/health` a la URL de la función. La función usa
un runtime propio (`provided.al2023`, arm64): Bun no es un runtime administrado de Lambda, así que
`bun run build:lambda` compila la API con Bun incluido en un solo ejecutable `bootstrap` que habla con
la Runtime API de Lambda (`src/lambda/`).

```bash
bun run build:lambda                       # dist/lambda/clothes-backend-lambda-arm64.zip
bun run build:lambda -- --arch=x64         # para probar en una máquina x86
bun run smoke:lambda                       # prueba de humo sin AWS (Runtime API falsa)
bun run smoke:lambda -- --binary=dist/lambda/arm64/bootstrap \
  --docker=public.ecr.aws/amazonlinux/amazonlinux:2023-minimal   # arm64 en Amazon Linux 2023
```

- Variables de la función: `NODE_ENV=production`, `PERSISTENCE=postgres`, `POSTGRES_CLIENT=data-api`,
  `AURORA_*`, `STORAGE=s3`, `S3_BUCKET`, `RUN_MIGRATIONS_ON_START=false`, `ORIGIN_VERIFY_SECRET`,
  `ADMIN_EMAIL` y `SMTP_*` (SES por el puerto 587). Las credenciales de AWS y `AWS_REGION` las pone Lambda.
- Migraciones: `aws lambda invoke --function-name <función> --payload '{"action":"migrate"}' --cli-binary-format raw-in-base64-out salida.json`
  aplica las del código desplegado con el rol de la función; o `bun run db:migrate` desde una máquina
  con las mismas variables y credenciales.
- Las fotos admiten hasta 4 MB: la URL de la función limita petición y respuesta a 6 MB y la foto
  viaja en base64.

## Migración desde Strapi

`src/tools/strapi-import/` pasa los datos de la app anterior (Strapi 5 sobre SQLite) a la base nueva.
El destino lo eligen las mismas variables que la API: `PERSISTENCE=sqlite` (`DATABASE_PATH`) o
`PERSISTENCE=postgres` (Aurora con `POSTGRES_CLIENT=data-api` y `AURORA_*`, o `POSTGRES_URL`); las
fotos van al almacén de `STORAGE` (`PHOTOS_DIR` o el bucket de `S3_BUCKET`/`S3_PREFIX`). Antes de
escribir aplica las migraciones pendientes. Se puede repetir: cada corrida **reemplaza todos los datos
de la base destino**, usuarios y sesiones incluidos, y borra las fotos que vinieron de una importación
anterior. El comando dice al empezar qué base y qué almacén va a reemplazar.

```bash
cp ../clothes-cms/.tmp/data.db /tmp/strapi.db       # trabajar siempre sobre una copia
bun run db:import-strapi -- --source /tmp/strapi.db --uploads ../clothes-cms/public/uploads --dry
bun run db:import-strapi -- --source /tmp/strapi.db --uploads ../clothes-cms/public/uploads
```

Contra Aurora se corre desde una máquina con credenciales de AWS en el entorno (Data API y S3 por
HTTPS, sin VPC), con las variables de la función (`infra/lambda.tf`):

```bash
PERSISTENCE=postgres POSTGRES_CLIENT=data-api AWS_REGION=… \
AURORA_RESOURCE_ARN=… AURORA_SECRET_ARN=… AURORA_DATABASE=… \
STORAGE=s3 S3_BUCKET=… S3_PREFIX=… \
bun run db:import-strapi -- --source /tmp/strapi.db --uploads ../clothes-cms/public/uploads
```

- `--source`: copia del `data.db` de Strapi (se abre en solo lectura). Obligatorio.
- `--uploads`: carpeta de fotos de Strapi. Por defecto `<source>/../../public/uploads`.
- `--dry`: hace todo sobre una SQLite en memoria; no se conecta a la base destino ni escribe fotos.

Qué hace:

1. Lee solo lo publicado (`published_at` no nulo) y resuelve las relaciones por las tablas `*_lnk`.
2. Limpia: omite cuentas sin cliente, deja una cuenta por cliente, omite usuarios sin confirmar o
   bloqueados, acota las unidades pagadas a la cantidad. Cada corrección sale como aviso.
3. Pasa los montos a unidades mínimas y avisa si un redondeo cambió algún valor.
4. Fija el precio de cada detalle como lo calculaba la app anterior: precio del producto y promoción
   vigente el día del detalle.
5. Copia las fotos con claves nuevas, inserta todo en una transacción y recalcula cada cuenta con el
   libro.
6. Concilia: filas por tabla, sumas por moneda y el libro de cada cuenta armado desde Strapi contra el
   de la base nueva. Termina con código 1 si encuentra diferencias.

Los avisos sobre valores guardados en Strapi (deuda o estado de una cuenta, total de una venta) no
son errores: la app anterior los recalculaba y el sistema nuevo también.

## Capas

```
src/
  domain/           entidades, reglas puras (ledger, pricing) y contratos (repositorios y puertos)
  application/      casos de uso: usan solo los contratos del dominio
  infrastructure/
    persistence/
      shared/       interfaces de los DAOs y repositorios comunes a los dos motores (sin SQL en ellos)
      sqlite/       DAOs sobre bun:sqlite y migraciones
      postgres/     DAOs, clientes (Data API de Aurora o Bun.sql) y migraciones
    storage/        fotos en carpeta o en S3
    mail/           correo por SMTP o consola
    security/       hash de contraseñas, secretos y límite de intentos
    system/         reloj y generador de ids
    create-infrastructure.ts  elige persistencia y almacén de fotos según el entorno
  api/              rutas y middlewares Hono → casos de uso
  config/           variables de entorno validadas
  lambda/           adaptador de AWS Lambda y cliente de su Runtime API
  tools/            utilidades fuera de las capas (importación desde Strapi)
  container.ts      composición: instancia casos de uso y adaptadores
  bootstrap.ts      arma la aplicación completa: infraestructura, migraciones, correo y API
  main.ts           entrada local (Bun.serve)
  lambda.ts         entrada de Lambda
  migrate.ts        solo migraciones
```

El dominio no importa nada de `application`, `infrastructure` ni `api`.

Flujo de una petición: `api/routes` → caso de uso de `application` → contrato del `domain` →
repositorio de `infrastructure/persistence/shared` → DAO del motor elegido → SQLite o Postgres.

## API

Toda `/api/*` pide la cookie de sesión `clothes_session`, salvo las rutas marcadas como públicas.
Los cuerpos van como `Content-Type: application/json`.

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/health` | `{ status: 'ok' }` (pública) |
| POST | `/api/auth/register` | `202 { data: { email, expiresAt } }`: envía el código al administrador (pública) |
| POST | `/api/auth/register/verify` | `201 { data: User }` con `{ email, code }` (pública) |
| POST | `/api/auth/login` | `{ data: User }` y la cookie de sesión (pública) |
| POST | `/api/auth/logout` | `204`, borra la cookie (pública) |
| GET | `/api/auth/me` | `{ data: User }` |
| POST | `/api/auth/password/forgot` | `202 { data: { email } }`, igual exista o no el correo (pública) |
| POST | `/api/auth/password/verify-code` | `{ data: { valid: true } }`, no consume el código (pública) |
| POST | `/api/auth/password/reset` | `204`, cierra todas las sesiones (pública) |
| POST | `/api/auth/password/change` | `204`, cierra las demás sesiones |
| GET | `/api/locations` | `{ data: Location[] }` |
| GET | `/api/locations/:id` | `{ data: Location }` |
| POST | `/api/locations` | `201 { data: Location }` |
| PATCH | `/api/locations/:id` | `{ data: Location }` |
| DELETE | `/api/locations/:id` | `204` |
| GET | `/api/{suppliers,supplies,customers,events,products,promos}` | `{ data, total, page, pageSize, pageCount }` (ver listados) |
| GET | `/api/{suppliers,supplies,customers,events,products,promos}/:id` | `{ data: Vista }` |
| POST | `/api/{suppliers,supplies,customers,events,products,promos}` | `201 { data: Vista }` |
| PATCH | `/api/{suppliers,supplies,customers,events,products,promos}/:id` | `{ data: Vista }`, solo los campos enviados |
| DELETE | `/api/{suppliers,supplies,customers,events,products,promos}/:id` | `204` |
| GET | `/api/suppliers/options` | `{ data: { id, name }[] }` para selectores |
| GET | `/api/supplies/states` | `{ data: { code, label, description }[] }` |
| GET | `/api/supplies/:supplyId/orders` | `{ data: Order[] }`, del más reciente al más antiguo |
| POST | `/api/supplies/:supplyId/orders` | `201 { data: Order }` con `{ quantity }` |
| PATCH/DELETE | `/api/supplies/:supplyId/orders/:orderId` | `{ data: Order }` / `204` |
| POST | `/api/{customers,events,products,promos}/import` | `201 { data: { created, deleted } }` con `{ rows, mode?, confirm? }` |
| GET | `/api/{customers,events,products,promos}/export?ids=a,b` | `{ data: Snapshot[] }`; sin `ids`, todos |
| PATCH | `/api/{customers,events,products,promos}/bulk` | `{ data: { updated } }` con `{ ids, changes }` |
| DELETE | `/api/{customers,events,products,promos}/bulk` | `{ data: { deleted } }` con `{ ids }` |
| GET | `/api/products/options?date=YYYY-MM-DD` | `{ data: ProductOption[] }`: todos, con `pricing` (mejor promo vigente ese día; hoy por defecto) |
| GET | `/api/products/categories`, `/api/products/subcategories` | `{ data: [...] }` del catálogo sembrado |
| POST | `/api/products/:id/retire`, `/api/products/:id/reactivate` | `{ data: Product }` |
| PUT | `/api/products/:id/photo` | `{ data: Product }`; cuerpo = la imagen cruda con `Content-Type: image/*` (jpg, png, gif, webp; máx. 5 MB) |
| GET | `/api/products/:id/photo` | la imagen, o `404` si no tiene |
| DELETE | `/api/products/:id/photo` | `{ data: Product }` |
| GET | `/api/customers/:id/account` | `{ data: Account }`: el libro de su cuenta |
| GET | `/api/customers/:id/sales` | `{ data: Sale[] }`: sus compras, de la más nueva a la más vieja; `404` sin cliente |
| GET | `/api/sales` | listado (`search`: `customer`, `description`; `sort`: `createdAt`, `totalMinor`, `state`, `method`) |
| POST | `/api/sales` | `201 { data: Sale, mergedIntoSaleId, mergedCount }` con `{ customerId, method, items: [{ productId, quantity, state? }], adjustmentMinor?, description?, firstPayment?: { amountMinor, method } }` |
| GET | `/api/sales/:id` | `{ data: Sale }` con `details`, `payments` y `ledger` (su bolsillo) |
| DELETE | `/api/sales/:id` | `204`; borra también sus detalles y abonos (`paymentsCount` para avisar antes) |
| DELETE | `/api/sales/bulk` | `{ data: { deleted } }` con `{ ids }` |
| GET | `/api/sales/export?ids=` | `{ data: Sale[] }`: las filas del listado (cliente y total incluidos) |
| GET | `/api/sales/methods`, `/api/sales/states` | `{ data: [{ code, label, description }] }` |
| PATCH | `/api/sales/:id` | `{ data: Sale }` con `{ method?, description?, adjustmentMinor?, items?: [{ id?, productId, quantity, state? }] }` |
| POST | `/api/sales/:id/notes` | `{ data: Sale }` con `{ description, productNames? }` |
| GET | `/api/accounts/:id` | `{ data: Account }`: deuda, abonos y bolsillos |
| GET | `/api/accounts/:id/summaries` | `{ data: Summary[] }`: un resumen por compra (y sueltos), del más nuevo al más viejo; `productsTotal − paymentsTotal = debt`, que cuadra con `balance` |
| GET | `/api/accounts/:id/payments` | `{ data: Payment[] }` |
| POST | `/api/accounts/:id/payments` | `201 { data: Payment }` con `{ amountMinor, method, saleId? }` |
| GET | `/api/accounts/:id/products` | `{ data: Detail[] }`: los fiados cargados a la cuenta |
| POST | `/api/accounts/:id/products` | `201 { data: Detail[] }` con `{ saleId, items: [{ productId, quantity, state? }] }` |
| PATCH | `/api/payments/:id` | `{ data: Payment }` con `{ amountMinor?, method? }` |
| DELETE | `/api/payments/:id` | `204` |
| PUT | `/api/details/:id/paid-units` | `{ data: { detail, applied, available, message } }` con `{ paidQuantity }` |
| DELETE | `/api/details/:id` | `204` |
| GET | `/api/customers/:id/events` | `{ data: Event[] }` |
| POST | `/api/customers/:id/events` | `201 { data: { linked } }` con `{ eventIds }`; los ya vinculados se ignoran |
| DELETE | `/api/customers/:id/events/:eventId` | `204` |
| GET | `/api/dashboard` | `{ data: Dashboard }` con `?range=&currency=&stockLow=` |

### Listados

Parámetros: `page` (desde 1), `pageSize` (10 por defecto, máx. 100), `search`, `fields` (campos
donde buscar, separados por coma; por defecto todos), `sort` y `dir` (`asc` | `desc`). Un campo no
permitido da 422.

| Módulo | Búsqueda | Orden |
|---|---|---|
| suppliers | `name`, `offeredProducts`, `location` | `name`, `phone`, `email`, `ordersCount`, `createdAt` |
| supplies | `name`, `supplier` | `name`, `stock`, `state`, `ordersCount`, `createdAt` |
| customers | `name` (nombre completo), `phone`, `email` | `firstName`, `lastName`, `phone`, `email`, `birthdate` (próximo cumpleaños; sin fecha al final), `createdAt` |
| events | `name`, `description` | `name`, `validFrom`, `validTo`, `createdAt` |
| products | `name`, `category`, `subcategory` (etiquetas) | `name`, `priceMinor`, `stock`, `state`, `createdAt` |
| promos | `name`, `description` | `name`, `discountValue`, `validFrom`, `validTo`, `createdAt` |

### Operaciones masivas

Son de todo o nada: si una fila falla no se guarda ninguna.

- **Carga** (`import`): valida todas las filas primero; los errores salen como
  `fieldErrors['rows.<índice desde 0>.<campo>']`. Un duplicado da `409` con `Fila N: …`.
  `mode: 'replace'` borra todo antes de cargar y exige `confirm` igual al total actual.
- **Edición** (`PATCH /bulk`): aplica los mismos `changes` a todos los `ids`; un id inexistente da 404.

### Reglas de borrado

- Proveedor: sus insumos quedan sin proveedor. Insumo: se borran sus pedidos.
- Cliente: se borra su cuenta; con ventas no se puede (`409`).
- Evento: se borran sus vínculos con clientes y productos.
- Producto: se borra su foto; si ya se vendió no se puede (`409`).
- Promoción: se borran sus vínculos; los detalles vendidos conservan su precio y pierden la referencia.

### Productos y promociones

- Montos en unidades mínimas: `priceMinor` (COP 50.000 = `5000000`); el descuento `fixed` también.
  `percentage` es un entero de 1 a 100.
- El estado sale del stock (`STOCK` / `NO_STOCK`); un producto retirado sigue retirado aunque cambie
  su stock, y al reactivarlo vuelve según su stock.
- La subcategoría debe ser de la categoría del producto.
- Una promoción nueva no puede empezar antes de hoy; al editarla, no antes del día en que se creó.
- Fotos en `PHOTOS_DIR` (`data/photos` por defecto). Se reconocen por su contenido, no por el tipo
  que declara el cliente.

### Ventas y cuentas

- El precio de cada detalle queda fijado al vender, con la mejor promoción del día.
- Estado del detalle (registrado): `PAID` por defecto, o `CREDIT` / `SEPARATE`; los fiados se cargan
  a la cuenta. El estado de la venta y el de la cuenta son proyecciones del libro y se recalculan
  en la misma transacción de cada movimiento.
- Lo fiado se suma a la compra fiada más vieja que siga abierta; lo de contado se queda en la venta
  del día. Si no queda nada de contado, la venta del día no se crea y su ajuste y nota pasan a la
  compra abierta.
- `firstPayment` abona la compra que quedó con lo fiado y no puede pasar de lo que esta debe.
- Un abono paga una compra (`saleId`) o, sin ella, los productos sueltos de la cuenta. Ni al crearlo
  ni al editarlo puede pasar de lo que esa compra debe; editar no cambia la compra que abona.
- Unidades pagadas: solo en detalles fiados, entre 0 y `quantity`, y marcar de más exige plata
  disponible de *su* compra. Si el abono cubre la compra entera, el libro la deja pagada (`applied`
  puede diferir de lo pedido).
- Editar una venta con `items` deja la lista exactamente así: los que traen `id` conservan precio y
  unidades pagadas (recortadas a la nueva cantidad), los nuevos toman el precio de hoy y los que
  faltan se borran.
- Las notas se anexan a la descripción con la fecha (`Actualización del 1 jul 2026:`) y los
  productos que entraron; nunca la reemplazan.

### Panel de control

- `range`: `today` | `week` | `month` (por defecto) | `semester` | `year`; `currency`: `COP`;
  `stockLow`: umbral de stock bajo, entero ≥ 0 (5 por defecto). Un valor no válido da 422.
- Mismas cifras que `getDashboardDataAction` de la app anterior, agregadas en SQL. Las fechas
  se evalúan en hora de Colombia: "hoy" empieza a la medianoche local y la tendencia agrupa por
  hora, día o mes locales. El periodo anterior es la misma ventana corrida hacia atrás; para
  `today`, ayer hasta la misma hora.
- Montos en unidades mínimas (`…Minor`). La deuda vigente sale del libro de cada cuenta abierta,
  igual que en la vista de la cuenta.
- Los empates de las listas (top de productos, stock bajo, cumpleaños, próximas promociones y
  eventos, proveedores) se desempatan por nombre.

Errores: `{ error: { code, message, fieldErrors? } }` con `400 BAD_REQUEST`, `401 UNAUTHORIZED`,
`404 NOT_FOUND`, `409 CONFLICT`, `415 UNSUPPORTED_MEDIA_TYPE`, `422 VALIDATION`,
`429 TOO_MANY_REQUESTS` (5 intentos cada 15 min por correo), `502 EXTERNAL_SERVICE` (falló el
correo), `500 INTERNAL`.

Códigos de 4 dígitos: duran 15 minutos y admiten 5 intentos.
