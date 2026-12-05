-- El método de pago de una venta pasa a ser opcional.
--
-- Una venta que solo fía o separa productos todavía no recibió dinero: no tiene
-- método. La regla (obligatorio si algo se pagó de contado) vive en el dominio;
-- la base solo deja de exigirlo. Los abonos siguen exigiendo el suyo.
--
-- SQLite no puede quitar un NOT NULL con ALTER TABLE: se reconstruye la tabla
-- en el mismo archivo (copiar, borrar, renombrar). `product_details` y
-- `account_payments` apuntan a `sales` con ON DELETE CASCADE: el migrador apaga
-- las llaves foráneas mientras migra para que el DROP no borre en cascada, y
-- comprueba con `foreign_key_check` que todo siga apuntando bien.

CREATE TABLE sales_new (
  id                 TEXT PRIMARY KEY,
  customer_id        TEXT NOT NULL REFERENCES customers (id),
  method             TEXT CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  -- Estado efectivo: proyección del libro, se recalcula en cada movimiento
  state              TEXT NOT NULL CHECK (state IN ('PAID', 'CREDIT', 'SEPARATE', 'COMBINED')),
  adjustment_minor   INTEGER NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  description        TEXT NOT NULL DEFAULT '',
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

INSERT INTO sales_new
  (id, customer_id, method, state, adjustment_minor, currency, description, legacy_document_id, created_at, updated_at)
SELECT id, customer_id, method, state, adjustment_minor, currency, description, legacy_document_id, created_at, updated_at
  FROM sales;

DROP TABLE sales;

ALTER TABLE sales_new RENAME TO sales;

CREATE INDEX sales_customer ON sales (customer_id);
CREATE INDEX sales_created_at ON sales (created_at);
