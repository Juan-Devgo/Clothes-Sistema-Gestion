import { migrationList } from '../../shared/migration';
import init from './0001_init.sql' with { type: 'text' };
import salePaymentsCascade from './0002_sale_payments_cascade.sql' with { type: 'text' };
import saleMethodOptional from './0003_sale_method_optional.sql' with { type: 'text' };

/**
 * Las migraciones de SQLite, en orden. Una nueva se agrega como archivo y aquí
 * (un test exige que esta lista y la carpeta coincidan); nunca se edita una ya
 * aplicada.
 */
export const SQLITE_MIGRATIONS = migrationList([
  { name: '0001_init.sql', sql: init },
  { name: '0002_sale_payments_cascade.sql', sql: salePaymentsCascade },
  { name: '0003_sale_method_optional.sql', sql: saleMethodOptional },
]);
