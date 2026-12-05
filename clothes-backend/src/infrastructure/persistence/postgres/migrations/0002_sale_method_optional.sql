-- El método de pago de una venta pasa a ser opcional (misma regla que la
-- migración 0003_sale_method_optional de SQLite).
--
-- Una venta que solo fía o separa productos todavía no recibió dinero: no tiene
-- método. La regla (obligatorio si algo se pagó de contado) vive en el dominio;
-- la base solo deja de exigirlo. El CHECK de valores ya acepta NULL. Los abonos
-- siguen exigiendo el suyo. Cambia el esquema en su sitio: no mueve filas.

-- statement
ALTER TABLE sales ALTER COLUMN method DROP NOT NULL;
