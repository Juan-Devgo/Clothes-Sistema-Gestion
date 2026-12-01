-- Borrar una venta borra también sus abonos.
--
-- Antes `account_payments.sale_id` no tenía acción y la base impedía borrar una
-- venta con abonos. Decisión de negocio: al borrar la venta se eliminan sus
-- abonos (la interfaz advierte antes). Los abonos sueltos (sale_id NULL) no se tocan.
--
-- SQLite no puede cambiar una llave foránea con ALTER TABLE: se reconstruye la
-- tabla. Ninguna otra tabla apunta a account_payments, así que basta con
-- copiar, borrar y renombrar.

CREATE TABLE account_payments_new (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  sale_id            TEXT REFERENCES sales (id) ON DELETE CASCADE,
  method             TEXT NOT NULL CHECK (method IN ('CASH', 'ADDI', 'DAVIPLATA', 'NEQUI', 'SISTECREDITO')),
  amount_minor       INTEGER NOT NULL CHECK (amount_minor > 0),
  currency           TEXT NOT NULL CHECK (currency IN ('COP', 'USD')),
  legacy_document_id TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
) STRICT;

INSERT INTO account_payments_new
  (id, account_id, sale_id, method, amount_minor, currency, legacy_document_id, created_at, updated_at)
SELECT id, account_id, sale_id, method, amount_minor, currency, legacy_document_id, created_at, updated_at
  FROM account_payments;

DROP TABLE account_payments;

ALTER TABLE account_payments_new RENAME TO account_payments;

CREATE INDEX account_payments_account_sale ON account_payments (account_id, sale_id);
CREATE INDEX account_payments_sale ON account_payments (sale_id);
