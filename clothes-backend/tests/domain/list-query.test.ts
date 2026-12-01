import { describe, expect, test } from 'bun:test';
import { listSpec, parseListQuery, toPage } from '@/domain/shared/list-query';
import { fieldErrorsOf } from '../support/errors';

const SPEC = listSpec(['name', 'phone'], ['name', 'createdAt']);

describe('parseListQuery', () => {
  test('sin parámetros usa la primera página de 10, sin búsqueda ni orden', () => {
    expect(parseListQuery(SPEC, {})).toEqual({
      page: 1,
      pageSize: 10,
      search: '',
      fields: [],
      sort: null,
      dir: 'asc',
    });
  });

  test('lee los parámetros de la URL (texto) y recorta la búsqueda', () => {
    const query = parseListQuery(SPEC, {
      page: '3',
      pageSize: '25',
      search: '  ana  ',
      fields: 'name, phone',
      sort: 'createdAt',
      dir: 'desc',
    });

    expect(query).toEqual({
      page: 3,
      pageSize: 25,
      search: 'ana',
      fields: ['name', 'phone'],
      sort: 'createdAt',
      dir: 'desc',
    });
  });

  test('rechaza campos y órdenes que el listado no admite', () => {
    const errors = fieldErrorsOf(() =>
      parseListQuery(SPEC, { fields: 'name,password', sort: 'password', dir: 'up' }),
    );

    expect(errors.fields).toEqual(['No se puede buscar en ese campo']);
    expect(errors.sort).toEqual(['No se puede ordenar por ese campo']);
    expect(errors.dir).toEqual(['La dirección debe ser asc o desc']);
  });

  test('rechaza páginas inválidas y tamaños de página fuera de rango', () => {
    const errors = fieldErrorsOf(() => parseListQuery(SPEC, { page: '0', pageSize: '500' }));

    expect(errors.page).toEqual(['La página debe ser mayor que cero']);
    expect(errors.pageSize).toEqual(['El tamaño de página no puede superar 100']);
    expect(fieldErrorsOf(() => parseListQuery(SPEC, { page: 'dos' })).page).toEqual([
      'La página debe ser un número',
    ]);
  });
});

describe('toPage', () => {
  test('calcula el número de páginas', () => {
    expect(toPage(['a', 'b'], 21, { page: 3, pageSize: 10 })).toEqual({
      data: ['a', 'b'],
      total: 21,
      page: 3,
      pageSize: 10,
      pageCount: 3,
    });
    expect(toPage([], 0, { page: 1, pageSize: 10 }).pageCount).toBe(0);
  });
});
