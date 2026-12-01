import { beforeEach, describe, expect, test } from 'bun:test';
import type { Container } from '@/container';
import { ConflictError, NotFoundError, ValidationError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { fieldErrorsOf } from '../support/errors';
import { createTestContainer } from '../support/test-app';

let c: Container;
beforeEach(() => {
  c = createTestContainer({ idPrefix: 'x' }).container;
});

const telas = { name: 'Telas SAS', offeredProducts: 'Telas' };

describe('proveedores', () => {
  test('crear devuelve la vista con ubicación y conteo de pedidos', () => {
    const location = c.locations.create.execute({ name: 'AXM', label: 'Armenia' });
    const created = c.suppliers.create.execute({ ...telas, locationId: location.id });

    expect(created).toMatchObject({
      name: 'Telas SAS',
      location: { id: location.id, name: 'AXM', label: 'Armenia' },
      ordersCount: 0,
    });
    expect(c.suppliers.get.execute(created.id)).toEqual(created);
  });

  test('una ubicación inexistente es un error del campo', () => {
    expect(fieldErrorsOf(() => c.suppliers.create.execute({ ...telas, locationId: 'nada' }))).toEqual({
      locationId: ['La ubicación no existe.'],
    });
  });

  test('nombre, teléfono o correo repetidos son conflicto', () => {
    c.suppliers.create.execute({ ...telas, email: 'a@b.co' });

    expect(() => c.suppliers.create.execute({ name: 'Otro', offeredProducts: 'x y', email: 'A@B.CO' })).toThrow(
      new ConflictError('Ya existe un proveedor con esos datos.'),
    );
  });

  test('actualizar, listar y borrar', () => {
    const { id } = c.suppliers.create.execute(telas);
    c.suppliers.create.execute({ name: 'Hilos', offeredProducts: 'Hilos' });

    expect(c.suppliers.update.execute(id, { phone: '+573001234567' }).phone).toBe('+573001234567');
    expect(c.suppliers.list.execute(parseListQuery(SUPPLIER_LIST, { search: 'tel' })).total).toBe(1);
    expect(c.suppliers.options.execute().map((s) => s.name)).toEqual(['Hilos', 'Telas SAS']);

    c.suppliers.delete.execute(id);
    expect(() => c.suppliers.get.execute(id)).toThrow(new NotFoundError('El proveedor no existe.'));
    expect(() => c.suppliers.update.execute(id, {})).toThrow(NotFoundError);
    expect(() => c.suppliers.delete.execute(id)).toThrow(NotFoundError);
  });
});

describe('insumos y pedidos', () => {
  test('el insumo valida su proveedor y su nombre único', () => {
    expect(fieldErrorsOf(() => c.supplies.create.execute({ name: 'Hilo', state: 'STOCK', supplierId: 'nada' }))).toEqual({
      supplierId: ['El proveedor no existe.'],
    });

    c.supplies.create.execute({ name: 'Hilo', state: 'STOCK' });
    expect(() => c.supplies.create.execute({ name: 'Hilo', state: 'NO_STOCK' })).toThrow(
      new ConflictError('Ya existe un insumo con ese nombre.'),
    );
  });

  test('los estados de insumo salen del catálogo', () => {
    expect(c.supplies.states.execute().map((s) => s.code)).toEqual(['STOCK', 'NO_STOCK', 'RETIRED']);
    expect(c.supplies.states.execute()[0]).toEqual({
      code: 'STOCK',
      label: 'Con Stock',
      description: 'Estado de un insumo cuando tiene stock y está disponible.',
    });
  });

  test('los pedidos cuelgan de su insumo y suman al proveedor', () => {
    const supplier = c.suppliers.create.execute(telas);
    const supply = c.supplies.create.execute({ name: 'Hilo', stock: 2, state: 'STOCK', supplierId: supplier.id });

    const order = c.orders.create.execute(supply.id, { quantity: 5 });
    expect(order).toMatchObject({ supplyId: supply.id, quantity: 5 });
    expect(c.orders.update.execute(supply.id, order.id, { quantity: 6 }).quantity).toBe(6);
    expect(c.orders.list.execute(supply.id)).toHaveLength(1);
    expect(c.supplies.get.execute(supply.id).ordersCount).toBe(1);
    expect(c.suppliers.get.execute(supplier.id).ordersCount).toBe(1);

    c.orders.delete.execute(supply.id, order.id);
    expect(c.orders.list.execute(supply.id)).toEqual([]);
  });

  test('un pedido de otro insumo o de un insumo inexistente no se encuentra', () => {
    const hilo = c.supplies.create.execute({ name: 'Hilo', state: 'STOCK' });
    const aguja = c.supplies.create.execute({ name: 'Aguja', state: 'STOCK' });
    const order = c.orders.create.execute(hilo.id, { quantity: 1 });

    expect(() => c.orders.update.execute(aguja.id, order.id, { quantity: 2 })).toThrow(
      new NotFoundError('El pedido no existe.'),
    );
    expect(() => c.orders.delete.execute(aguja.id, order.id)).toThrow(NotFoundError);
    expect(() => c.orders.create.execute('nada', { quantity: 1 })).toThrow(new NotFoundError('El insumo no existe.'));
    expect(() => c.orders.list.execute('nada')).toThrow(NotFoundError);
    expect(() => c.orders.create.execute(hilo.id, { quantity: 0 })).toThrow(ValidationError);
  });
});
