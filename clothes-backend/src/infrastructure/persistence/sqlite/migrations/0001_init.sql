-- Esquema inicial de clothes.
--
-- Convenciones:
--   * ids TEXT (UUIDv7, ordenables por tiempo).
--   * Fechas TEXT en ISO 8601 UTC; los días sin hora como YYYY-MM-DD.
--   * Dinero INTEGER en unidades mínimas (centavos), columnas con sufijo _minor.
--   * Estados y métodos con CHECK; sus etiquetas viven en el dominio.
--   * legacy_document_id: documentId de Strapi, para rastrear la migración.

-- ─── Autenticación ───────────────────────────────────────────────────────────

CREATE TABLE users (
  id                 TEXT PRIMARY KEY,
  username           TEXT NOT NULL UNIQUE,
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash      TEXT NOT NULL,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX sessions_user_id ON sessions (user_id);

-- Códigos de un solo uso: aprobación de registro y cambio de contraseña
CREATE TABLE auth_codes (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL COLLATE NOCASE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD')),
  code_hash  TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX auth_codes_email_purpose ON auth_codes (email, purpose);

-- Registro a la espera del código del administrador. Solo guarda el hash.
CREATE TABLE pending_registrations (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  created_at    TEXT NOT NULL
) STRICT;

-- ─── Catálogos ───────────────────────────────────────────────────────────────

CREATE TABLE product_categories (
  code        TEXT PRIMARY KEY,
  label       TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE product_subcategories (
  code          TEXT PRIMARY KEY,
  category_code TEXT NOT NULL REFERENCES product_categories (code),
  label         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  UNIQUE (category_code, label)
) STRICT;

CREATE TABLE locations (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  label              TEXT NOT NULL UNIQUE,
  description        TEXT,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

-- ─── Clientes y cuentas ──────────────────────────────────────────────────────

CREATE TABLE customers (
  id                 TEXT PRIMARY KEY,
  first_name         TEXT NOT NULL,
  last_name          TEXT NOT NULL,
  phone              TEXT NOT NULL UNIQUE,
  email              TEXT UNIQUE COLLATE NOCASE,
  birthdate          TEXT CHECK (birthdate IS NULL OR birthdate GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  tastes             TEXT,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

-- Una cuenta por cliente. Su estado es una proyección del libro.
CREATE TABLE accounts (
  id                 TEXT PRIMARY KEY,
  customer_id        TEXT NOT NULL UNIQUE REFERENCES customers (id) ON DELETE CASCADE,
  state              TEXT NOT NULL DEFAULT 'FREE' CHECK (state IN ('FREE', 'SEPARATE', 'CREDIT', 'COMBINED')),
  currency           TEXT NOT NULL DEFAULT 'COP' CHECK (currency IN ('COP', 'USD')),
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

-- ─── Productos y promociones ─────────────────────────────────────────────────

CREATE TABLE products (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  description        TEXT NOT NULL DEFAULT '',
  price_minor        INTEGER NOT NULL CHECK (price_minor >= 0),
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  stock              INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  state              TEXT NOT NULL CHECK (state IN ('STOCK', 'NO_STOCK', 'RETIRED')),
  category_code      TEXT REFERENCES product_categories (code),
  subcategory_code   TEXT REFERENCES product_subcategories (code),
  photo_key          TEXT,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX products_category ON products (category_code, subcategory_code);

CREATE TABLE promos (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  -- percentage: porcentaje entero (1..100). fixed: unidades mínimas.
  discount_type      TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value     INTEGER NOT NULL CHECK (discount_value > 0),
  valid_from         TEXT,
  valid_to           TEXT,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  CHECK (discount_type <> 'percentage' OR discount_value <= 100),
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to)
) STRICT;

CREATE TABLE product_promos (
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  promo_id   TEXT NOT NULL REFERENCES promos (id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, promo_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX product_promos_promo ON product_promos (promo_id);

-- ─── Eventos ─────────────────────────────────────────────────────────────────

CREATE TABLE events (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  valid_from         TEXT,
  valid_to           TEXT,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to)
) STRICT;

CREATE TABLE event_customers (
  event_id    TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, customer_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX event_customers_customer ON event_customers (customer_id);

CREATE TABLE event_products (
  event_id   TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX event_products_product ON event_products (product_id);

-- ─── Ventas, detalles y abonos ───────────────────────────────────────────────

CREATE TABLE sales (
  id                 TEXT PRIMARY KEY,
  customer_id        TEXT NOT NULL REFERENCES customers (id),
  method             TEXT NOT NULL CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  -- Estado efectivo: proyección del libro, se recalcula en cada movimiento
  state              TEXT NOT NULL CHECK (state IN ('PAID', 'CREDIT', 'SEPARATE', 'COMBINED')),
  adjustment_minor   INTEGER NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  description        TEXT NOT NULL DEFAULT '',
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX sales_customer ON sales (customer_id);
CREATE INDEX sales_created_at ON sales (created_at);

-- Un producto llevado por el cliente: en una venta, cargado a la cuenta, o ambos.
-- El precio queda fijado al vender; cambiar el producto o la promo no lo altera.
CREATE TABLE product_details (
  id                 TEXT PRIMARY KEY,
  product_id         TEXT NOT NULL REFERENCES products (id),
  sale_id            TEXT REFERENCES sales (id) ON DELETE CASCADE,
  account_id         TEXT REFERENCES accounts (id) ON DELETE CASCADE,
  quantity           INTEGER NOT NULL CHECK (quantity > 0),
  paid_quantity      INTEGER NOT NULL DEFAULT 0 CHECK (paid_quantity >= 0),
  -- Estado registrado: la memoria de cómo se llevó; no cambia al cobrar
  state              TEXT NOT NULL CHECK (state IN ('PAID', 'CREDIT', 'SEPARATE', 'COMBINED')),
  list_price_minor   INTEGER NOT NULL CHECK (list_price_minor >= 0),
  unit_price_minor   INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  promo_id           TEXT REFERENCES promos (id) ON DELETE SET NULL,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  CHECK (paid_quantity <= quantity),
  CHECK (unit_price_minor <= list_price_minor),
  CHECK (sale_id IS NOT NULL OR account_id IS NOT NULL)
) STRICT;

CREATE INDEX product_details_sale ON product_details (sale_id);
CREATE INDEX product_details_account ON product_details (account_id);
CREATE INDEX product_details_product ON product_details (product_id);

-- Cada abono pertenece al bolsillo de una compra (sale_id) o al de los sueltos (NULL)
CREATE TABLE account_payments (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  sale_id            TEXT REFERENCES sales (id),
  method             TEXT NOT NULL CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  amount_minor       INTEGER NOT NULL CHECK (amount_minor > 0),
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX account_payments_account_sale ON account_payments (account_id, sale_id);
CREATE INDEX account_payments_sale ON account_payments (sale_id);

-- ─── Proveedores e insumos ───────────────────────────────────────────────────

CREATE TABLE suppliers (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  phone              TEXT UNIQUE,
  email              TEXT UNIQUE COLLATE NOCASE,
  offered_products   TEXT NOT NULL DEFAULT '',
  location_id        TEXT REFERENCES locations (id) ON DELETE SET NULL,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX suppliers_location ON suppliers (location_id);

CREATE TABLE supplies (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  stock              INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  state              TEXT NOT NULL CHECK (state IN ('STOCK', 'NO_STOCK', 'RETIRED')),
  supplier_id        TEXT REFERENCES suppliers (id) ON DELETE SET NULL,
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX supplies_supplier ON supplies (supplier_id);

-- Pedido de un insumo. El conteo por proveedor se calcula, no se guarda.
CREATE TABLE orders (
  id                 TEXT PRIMARY KEY,
  supply_id          TEXT NOT NULL REFERENCES supplies (id) ON DELETE CASCADE,
  quantity           INTEGER NOT NULL CHECK (quantity > 0),
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

CREATE INDEX orders_supply ON orders (supply_id);

-- ─── Datos de referencia ─────────────────────────────────────────────────────

INSERT INTO product_categories (code, label, description) VALUES
  ('BAGS',     'Bolsos',   'Productos de bolsos, carteras, morrales y relacionados.'),
  ('BELTS',    'Correas',  'Productos de correas para pantalones y relacionados'),
  ('CLOTHES',  'Ropa',     'Productos de ropa.'),
  ('JEWELRY',  'Joyería',  'Productos de bisutería.'),
  ('OMNILIFE', 'Omnilife', 'Productos de Omnilife'),
  ('PERFUME',  'Lociones', 'Productos de perfume y relacionados.'),
  ('SHOES',    'Zapatos',  'Productos de zapatos.'),
  ('WATCHES',  'Relojes',  'Productos de relojes.');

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
