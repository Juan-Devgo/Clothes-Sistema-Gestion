-- Esquema de clothes en Postgres: el estado final de las migraciones de SQLite
-- 0001_init y 0002_sale_payments_cascade (borrar una venta borra sus abonos).
--
-- La Data API ejecuta una sentencia por llamada: cada sentencia va después de
-- una línea `-- statement` y el migrador las corre una a una, todas en la
-- transacción de la migración.
--
-- Convenciones (las mismas filas que en SQLite, para compartir los mapeos):
--   * Texto `COLLATE "C"`: compara y ordena por bytes, como SQLite. Con "C",
--     `lower()` e `ILIKE` solo pliegan ASCII, igual que NOCASE y LIKE de SQLite.
--   * ids TEXT (UUIDv7). Fechas TEXT en ISO 8601 UTC; días sin hora YYYY-MM-DD.
--   * Enteros BIGINT (dinero en unidades mínimas, columnas `_minor`).
--   * Sin mayúsculas (los correos): índice único sobre `lower(columna)`.
--   * Las restricciones únicas y llaves primarias se llaman `tabla.col1,col2`,
--     como el mensaje de SQLite: así `DuplicateKeyError` trae los mismos campos.

-- ─── Autenticación ───────────────────────────────────────────────────────────

-- statement
CREATE TABLE users (
  id                 TEXT COLLATE "C" CONSTRAINT "users.id" PRIMARY KEY,
  username           TEXT COLLATE "C" NOT NULL CONSTRAINT "users.username" UNIQUE,
  email              TEXT COLLATE "C" NOT NULL,
  password_hash      TEXT COLLATE "C" NOT NULL,
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "users.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE UNIQUE INDEX "users.email" ON users (lower(email));

-- statement
CREATE TABLE sessions (
  id         TEXT COLLATE "C" CONSTRAINT "sessions.id" PRIMARY KEY,
  user_id    TEXT COLLATE "C" NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT COLLATE "C" NOT NULL CONSTRAINT "sessions.token_hash" UNIQUE,
  expires_at TEXT COLLATE "C" NOT NULL,
  created_at TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX sessions_user_id ON sessions (user_id);

-- Códigos de un solo uso: aprobación de registro y cambio de contraseña
-- statement
CREATE TABLE auth_codes (
  id         TEXT COLLATE "C" CONSTRAINT "auth_codes.id" PRIMARY KEY,
  email      TEXT COLLATE "C" NOT NULL,
  purpose    TEXT COLLATE "C" NOT NULL CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD')),
  code_hash  TEXT COLLATE "C" NOT NULL,
  attempts   BIGINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at TEXT COLLATE "C" NOT NULL,
  used_at    TEXT COLLATE "C",
  created_at TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX auth_codes_email_purpose ON auth_codes (lower(email), purpose);

-- Registro a la espera del código del administrador. Solo guarda el hash.
-- statement
CREATE TABLE pending_registrations (
  id            TEXT COLLATE "C" CONSTRAINT "pending_registrations.id" PRIMARY KEY,
  username      TEXT COLLATE "C" NOT NULL,
  email         TEXT COLLATE "C" NOT NULL,
  password_hash TEXT COLLATE "C" NOT NULL,
  expires_at    TEXT COLLATE "C" NOT NULL,
  created_at    TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE UNIQUE INDEX "pending_registrations.email" ON pending_registrations (lower(email));

-- ─── Catálogos ───────────────────────────────────────────────────────────────

-- statement
CREATE TABLE product_categories (
  code        TEXT COLLATE "C" CONSTRAINT "product_categories.code" PRIMARY KEY,
  label       TEXT COLLATE "C" NOT NULL CONSTRAINT "product_categories.label" UNIQUE,
  description TEXT COLLATE "C" NOT NULL DEFAULT ''
);

-- statement
CREATE TABLE product_subcategories (
  code          TEXT COLLATE "C" CONSTRAINT "product_subcategories.code" PRIMARY KEY,
  category_code TEXT COLLATE "C" NOT NULL REFERENCES product_categories (code),
  label         TEXT COLLATE "C" NOT NULL,
  description   TEXT COLLATE "C" NOT NULL DEFAULT '',
  CONSTRAINT "product_subcategories.category_code,label" UNIQUE (category_code, label)
);

-- statement
CREATE TABLE locations (
  id                 TEXT COLLATE "C" CONSTRAINT "locations.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL CONSTRAINT "locations.name" UNIQUE,
  label              TEXT COLLATE "C" NOT NULL CONSTRAINT "locations.label" UNIQUE,
  description        TEXT COLLATE "C",
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "locations.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- ─── Clientes y cuentas ──────────────────────────────────────────────────────

-- statement
CREATE TABLE customers (
  id                 TEXT COLLATE "C" CONSTRAINT "customers.id" PRIMARY KEY,
  first_name         TEXT COLLATE "C" NOT NULL,
  last_name          TEXT COLLATE "C" NOT NULL,
  phone              TEXT COLLATE "C" NOT NULL CONSTRAINT "customers.phone" UNIQUE,
  email              TEXT COLLATE "C",
  birthdate          TEXT COLLATE "C" CHECK (birthdate IS NULL OR birthdate ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  tastes             TEXT COLLATE "C",
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "customers.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE UNIQUE INDEX "customers.email" ON customers (lower(email));

-- Una cuenta por cliente. Su estado es una proyección del libro.
-- statement
CREATE TABLE accounts (
  id                 TEXT COLLATE "C" CONSTRAINT "accounts.id" PRIMARY KEY,
  customer_id        TEXT COLLATE "C" NOT NULL CONSTRAINT "accounts.customer_id" UNIQUE
                       REFERENCES customers (id) ON DELETE CASCADE,
  state              TEXT COLLATE "C" NOT NULL DEFAULT 'FREE' CHECK (state IN ('FREE', 'SEPARATE', 'CREDIT', 'COMBINED')),
  currency           TEXT COLLATE "C" NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "accounts.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- ─── Productos y promociones ─────────────────────────────────────────────────

-- statement
CREATE TABLE products (
  id                 TEXT COLLATE "C" CONSTRAINT "products.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL CONSTRAINT "products.name" UNIQUE,
  description        TEXT COLLATE "C" NOT NULL DEFAULT '',
  price_minor        BIGINT NOT NULL CHECK (price_minor >= 0),
  currency           TEXT COLLATE "C" NOT NULL CHECK (currency IN ('COP', 'USD')),
  stock              BIGINT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  state              TEXT COLLATE "C" NOT NULL CHECK (state IN ('STOCK', 'NO_STOCK', 'RETIRED')),
  category_code      TEXT COLLATE "C" REFERENCES product_categories (code),
  subcategory_code   TEXT COLLATE "C" REFERENCES product_subcategories (code),
  photo_key          TEXT COLLATE "C",
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "products.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX products_category ON products (category_code, subcategory_code);

-- statement
CREATE TABLE promos (
  id                 TEXT COLLATE "C" CONSTRAINT "promos.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL,
  description        TEXT COLLATE "C" NOT NULL DEFAULT '',
  -- percentage: porcentaje entero (1..100). fixed: unidades mínimas.
  discount_type      TEXT COLLATE "C" NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value     BIGINT NOT NULL CHECK (discount_value > 0),
  valid_from         TEXT COLLATE "C",
  valid_to           TEXT COLLATE "C",
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "promos.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL,
  CHECK (discount_type <> 'percentage' OR discount_value <= 100),
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to)
);

-- statement
CREATE TABLE product_promos (
  product_id TEXT COLLATE "C" NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  promo_id   TEXT COLLATE "C" NOT NULL REFERENCES promos (id) ON DELETE CASCADE,
  CONSTRAINT "product_promos.product_id,promo_id" PRIMARY KEY (product_id, promo_id)
);

-- statement
CREATE INDEX product_promos_promo ON product_promos (promo_id);

-- ─── Eventos ─────────────────────────────────────────────────────────────────

-- statement
CREATE TABLE events (
  id                 TEXT COLLATE "C" CONSTRAINT "events.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL,
  description        TEXT COLLATE "C" NOT NULL DEFAULT '',
  valid_from         TEXT COLLATE "C",
  valid_to           TEXT COLLATE "C",
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "events.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL,
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to)
);

-- statement
CREATE TABLE event_customers (
  event_id    TEXT COLLATE "C" NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  customer_id TEXT COLLATE "C" NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT "event_customers.event_id,customer_id" PRIMARY KEY (event_id, customer_id)
);

-- statement
CREATE INDEX event_customers_customer ON event_customers (customer_id);

-- statement
CREATE TABLE event_products (
  event_id   TEXT COLLATE "C" NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  product_id TEXT COLLATE "C" NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT "event_products.event_id,product_id" PRIMARY KEY (event_id, product_id)
);

-- statement
CREATE INDEX event_products_product ON event_products (product_id);

-- ─── Ventas, detalles y abonos ───────────────────────────────────────────────

-- statement
CREATE TABLE sales (
  id                 TEXT COLLATE "C" CONSTRAINT "sales.id" PRIMARY KEY,
  customer_id        TEXT COLLATE "C" NOT NULL REFERENCES customers (id),
  method             TEXT COLLATE "C" NOT NULL CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  -- Estado efectivo: proyección del libro, se recalcula en cada movimiento
  state              TEXT COLLATE "C" NOT NULL CHECK (state IN ('PAID', 'CREDIT', 'SEPARATE', 'COMBINED')),
  adjustment_minor   BIGINT NOT NULL DEFAULT 0,
  currency           TEXT COLLATE "C" NOT NULL CHECK (currency IN ('COP', 'USD')),
  description        TEXT COLLATE "C" NOT NULL DEFAULT '',
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "sales.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX sales_customer ON sales (customer_id);

-- statement
CREATE INDEX sales_created_at ON sales (created_at);

-- Un producto llevado por el cliente: en una venta, cargado a la cuenta, o ambos.
-- El precio queda fijado al vender; cambiar el producto o la promo no lo altera.
-- statement
CREATE TABLE product_details (
  id                 TEXT COLLATE "C" CONSTRAINT "product_details.id" PRIMARY KEY,
  product_id         TEXT COLLATE "C" NOT NULL REFERENCES products (id),
  sale_id            TEXT COLLATE "C" REFERENCES sales (id) ON DELETE CASCADE,
  account_id         TEXT COLLATE "C" REFERENCES accounts (id) ON DELETE CASCADE,
  quantity           BIGINT NOT NULL CHECK (quantity > 0),
  paid_quantity      BIGINT NOT NULL DEFAULT 0 CHECK (paid_quantity >= 0),
  -- Estado registrado: la memoria de cómo se llevó; no cambia al cobrar
  state              TEXT COLLATE "C" NOT NULL CHECK (state IN ('PAID', 'CREDIT', 'SEPARATE', 'COMBINED')),
  list_price_minor   BIGINT NOT NULL CHECK (list_price_minor >= 0),
  unit_price_minor   BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  currency           TEXT COLLATE "C" NOT NULL CHECK (currency IN ('COP', 'USD')),
  promo_id           TEXT COLLATE "C" REFERENCES promos (id) ON DELETE SET NULL,
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "product_details.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL,
  CHECK (paid_quantity <= quantity),
  CHECK (unit_price_minor <= list_price_minor),
  CHECK (sale_id IS NOT NULL OR account_id IS NOT NULL)
);

-- statement
CREATE INDEX product_details_sale ON product_details (sale_id);

-- statement
CREATE INDEX product_details_account ON product_details (account_id);

-- statement
CREATE INDEX product_details_product ON product_details (product_id);

-- Cada abono pertenece al bolsillo de una compra (sale_id) o al de los sueltos (NULL).
-- Borrar la venta borra sus abonos; los sueltos no se tocan.
-- statement
CREATE TABLE account_payments (
  id                 TEXT COLLATE "C" CONSTRAINT "account_payments.id" PRIMARY KEY,
  account_id         TEXT COLLATE "C" NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  sale_id            TEXT COLLATE "C" REFERENCES sales (id) ON DELETE CASCADE,
  method             TEXT COLLATE "C" NOT NULL CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  amount_minor       BIGINT NOT NULL CHECK (amount_minor > 0),
  currency           TEXT COLLATE "C" NOT NULL CHECK (currency IN ('COP', 'USD')),
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "account_payments.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX account_payments_account_sale ON account_payments (account_id, sale_id);

-- statement
CREATE INDEX account_payments_sale ON account_payments (sale_id);

-- ─── Proveedores e insumos ───────────────────────────────────────────────────

-- statement
CREATE TABLE suppliers (
  id                 TEXT COLLATE "C" CONSTRAINT "suppliers.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL CONSTRAINT "suppliers.name" UNIQUE,
  phone              TEXT COLLATE "C" CONSTRAINT "suppliers.phone" UNIQUE,
  email              TEXT COLLATE "C",
  offered_products   TEXT COLLATE "C" NOT NULL DEFAULT '',
  location_id        TEXT COLLATE "C" REFERENCES locations (id) ON DELETE SET NULL,
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "suppliers.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE UNIQUE INDEX "suppliers.email" ON suppliers (lower(email));

-- statement
CREATE INDEX suppliers_location ON suppliers (location_id);

-- statement
CREATE TABLE supplies (
  id                 TEXT COLLATE "C" CONSTRAINT "supplies.id" PRIMARY KEY,
  name               TEXT COLLATE "C" NOT NULL CONSTRAINT "supplies.name" UNIQUE,
  stock              BIGINT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  state              TEXT COLLATE "C" NOT NULL CHECK (state IN ('STOCK', 'NO_STOCK', 'RETIRED')),
  supplier_id        TEXT COLLATE "C" REFERENCES suppliers (id) ON DELETE SET NULL,
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "supplies.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX supplies_supplier ON supplies (supplier_id);

-- Pedido de un insumo. El conteo por proveedor se calcula, no se guarda.
-- statement
CREATE TABLE orders (
  id                 TEXT COLLATE "C" CONSTRAINT "orders.id" PRIMARY KEY,
  supply_id          TEXT COLLATE "C" NOT NULL REFERENCES supplies (id) ON DELETE CASCADE,
  quantity           BIGINT NOT NULL CHECK (quantity > 0),
  legacy_document_id TEXT COLLATE "C" CONSTRAINT "orders.legacy_document_id" UNIQUE,
  created_at         TEXT COLLATE "C" NOT NULL,
  updated_at         TEXT COLLATE "C" NOT NULL
);

-- statement
CREATE INDEX orders_supply ON orders (supply_id);

-- ─── Datos de referencia ─────────────────────────────────────────────────────

-- statement
INSERT INTO product_categories (code, label, description) VALUES
  ('BAGS',     'Bolsos',   'Productos de bolsos, carteras, morrales y relacionados.'),
  ('BELTS',    'Correas',  'Productos de correas para pantalones y relacionados'),
  ('CLOTHES',  'Ropa',     'Productos de ropa.'),
  ('JEWELRY',  'Joyería',  'Productos de bisutería.'),
  ('OMNILIFE', 'Omnilife', 'Productos de Omnilife'),
  ('PERFUME',  'Lociones', 'Productos de perfume y relacionados.'),
  ('SHOES',    'Zapatos',  'Productos de zapatos.'),
  ('WATCHES',  'Relojes',  'Productos de relojes.');

-- statement
INSERT INTO product_subcategories (code, category_code, label) VALUES
  ('BLOUSE',          'CLOTHES', 'Blusa'),
  ('PANTS',           'CLOTHES', 'Pantalón'),
  ('SKIRT',           'CLOTHES', 'Falda'),
  ('DRESS',           'CLOTHES', 'Vestido'),
  ('SHORT',           'CLOTHES', 'Short'),
  ('MAN_SHIRT',       'CLOTHES', 'Camisa Hombre'),
  ('COVERALL',        'CLOTHES', 'Buzo'),
  ('JACKET',          'CLOTHES', 'Chaqueta'),
  ('LEGGINGS',        'CLOTHES', 'Leggings'),
  ('KIDS_CLOTHES',    'CLOTHES', 'Ropa Niño'),
  ('BOOTS',           'SHOES',   'Botas'),
  ('LADY_SHOES',      'SHOES',   'Zapatos Dama'),
  ('BARGAIN_SHOES',   'SHOES',   'Calzado Saldos'),
  ('MAN_SHOES',       'SHOES',   'Zapatos Hombre'),
  ('SILVER',          'JEWELRY', 'Plata'),
  ('LAMINATED_GOLD',  'JEWELRY', 'Oro Laminado'),
  ('STEEL',           'JEWELRY', 'Acero'),
  ('RHODIUM',         'JEWELRY', 'Rodio'),
  ('GOLFI_GOLD',      'JEWELRY', 'Oro Golfi');
