import { describe, expect, test } from 'bun:test';
import { PAGE_SIZES, tableSearchSchema, toListQuery } from '@/lib/table-search';

describe('tableSearchSchema', () => {
  test('sin parámetros usa los valores por defecto', () => {
    expect(tableSearchSchema.parse({})).toEqual({ page: 1, pageSize: 10, search: '', dir: 'asc' });
  });

  test('acepta valores válidos (también como texto, como llegan de la URL)', () => {
    expect(
      tableSearchSchema.parse({
        page: '3',
        pageSize: '25',
        search: 'camisa',
        fields: ['name'],
        sort: 'name',
        dir: 'desc',
      }),
    ).toEqual({ page: 3, pageSize: 25, search: 'camisa', fields: ['name'], sort: 'name', dir: 'desc' });
  });

  test('los valores inválidos vuelven al valor por defecto en vez de romper la página', () => {
    expect(
      tableSearchSchema.parse({ page: '-2', pageSize: 7, search: 42, dir: 'arriba', fields: 'x' }),
    ).toEqual({ page: 1, pageSize: 10, search: '', dir: 'asc' });
  });

  test('los tamaños de página son los de la app anterior', () => {
    expect(PAGE_SIZES).toEqual([10, 15, 20, 25, 30]);
  });
});

describe('toListQuery', () => {
  test('arma el contrato de listados de la API', () => {
    expect(
      toListQuery({ page: 2, pageSize: 20, search: ' ana ', fields: ['name', 'phone'], sort: 'name', dir: 'desc' }),
    ).toEqual({ page: 2, pageSize: 20, search: 'ana', fields: ['name', 'phone'], sort: 'name', dir: 'desc' });
  });

  test('omite búsqueda vacía y la dirección si no hay orden', () => {
    expect(toListQuery({ page: 1, pageSize: 10, search: '  ', dir: 'asc' })).toEqual({
      page: 1,
      pageSize: 10,
    });
  });
});
