import { describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';
import { constraintFields, translatePostgresError } from '@/infrastructure/persistence/postgres/postgres-errors';

/** Un error de `Bun.sql` como el que da el servidor */
function bunError(errno: string, constraint?: string): Error {
  return Object.assign(new SQL.PostgresError('violación', { code: 'ERR_POSTGRES_SERVER_ERROR', errno, constraint } as never), {
    errno,
    constraint,
  });
}

/** Una excepción de la Data API (el SDK la reconoce por `name`) */
function dataApiError(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

describe('traducción de errores de Postgres', () => {
  test('Bun.sql: unicidad con los campos de la restricción y clave foránea', () => {
    const duplicate = translatePostgresError(bunError('23505', 'suppliers.name'));
    expect(duplicate).toBeInstanceOf(DuplicateKeyError);
    expect((duplicate as DuplicateKeyError).fields).toEqual(['name']);

    expect(translatePostgresError(bunError('23503', 'suppliers_location_id_fkey'))).toBeInstanceOf(ForeignKeyError);
  });

  test('Data API: lee el SQLSTATE y la restricción del mensaje', () => {
    const duplicate = translatePostgresError(
      dataApiError(
        'DatabaseErrorException',
        'ERROR: duplicate key value violates unique constraint "event_customers.event_id,customer_id"\n  Detail: Key (event_id, customer_id)=(e, c) already exists.; SQLState: 23505',
      ),
    );
    expect((duplicate as DuplicateKeyError).fields).toEqual(['event_id', 'customer_id']);

    const foreign = dataApiError(
      'BadRequestException',
      'ERROR: insert or update on table "products" violates foreign key constraint "products_category_code_fkey"; SQLState: 23503',
    );
    expect(translatePostgresError(foreign)).toBeInstanceOf(ForeignKeyError);
  });

  test('Data API sin SQLSTATE: decide el texto', () => {
    const duplicate = translatePostgresError(
      dataApiError('DatabaseErrorException', 'ERROR: duplicate key value violates unique constraint "users.email"'),
    );
    expect((duplicate as DuplicateKeyError).fields).toEqual(['email']);
    expect(
      translatePostgresError(dataApiError('BadRequestException', 'update or delete on table "x" violates foreign key constraint "y"')),
    ).toBeInstanceOf(ForeignKeyError);
  });

  test('lo demás pasa igual', () => {
    const other = [
      bunError('42P01'),
      dataApiError('DatabaseErrorException', 'ERROR: relation "nada" does not exist; SQLState: 42P01'),
      // Mismo texto, pero no viene de Postgres
      new Error('duplicate key value violates unique constraint "x.y"'),
      'no es un Error',
    ];
    for (const error of other) expect(translatePostgresError(error)).toBe(error);
  });

  test('campos de una restricción con nombre `tabla.col1,col2`', () => {
    expect(constraintFields('customers.phone')).toEqual(['phone']);
    expect(constraintFields('t.a, b')).toEqual(['a', 'b']);
    expect(constraintFields('customers_pkey')).toEqual([]);
    expect(constraintFields(undefined)).toEqual([]);
  });
});
