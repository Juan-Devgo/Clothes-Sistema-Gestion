import { beforeEach, describe, expect, test } from 'bun:test';
import type { Container } from '@/container';
import { ConflictError, NotFoundError, ValidationError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { asyncFieldErrorsOf } from '../support/errors';
import { describeEachEngine } from '../support/engines';
import { useTestContainer } from '../support/test-app';

let c: Container;

describeEachEngine('proveedores e insumos', (engine) => {
  const container = useTestContainer(engine, { idPrefix: 'x' });
  beforeEach(() => {
    c = container().container;
  });

  const telas = { name: 'Telas SAS', offeredProducts: 'Telas' };

  describe('proveedores', () => {
    test('crear devuelve la vista con ubicación y conteo de pedidos', async () => {
      const location = await c.locations.create.execute({ name: 'AXM', label: 'Armenia' });
      const created = await c.suppliers.create.execute({ ...telas, locationId: location.id });

      expect(created).toMatchObject({
        name: 'Telas SAS',
        location: { id: location.id, name: 'AXM', label: 'Armenia' },
        ordersCount: 0,
      });
      expect(await c.suppliers.get.execute(created.id)).toEqual(created);
    });

    test('una ubicación inexistente es un error del campo', async () => {
      expect(await asyncFieldErrorsOf(() => c.suppliers.create.execute({ ...telas, locationId: 'nada' }))).toEqual({
        locationId: ['La ubicación no existe.'],
      });
    });

    test('nombre, teléfono o correo repetidos son conflicto', async () => {
      await c.suppliers.create.execute({ ...telas, email: 'a@b.co' });

      await expect(c.suppliers.create.execute({ name: 'Otro', offeredProducts: 'x y', email: 'A@B.CO' })).rejects.toThrow(
        new ConflictError('Ya existe un proveedor con esos datos.'),
      );
    });

    test('actualizar, listar y borrar', async () => {
      const { id } = await c.suppliers.create.execute(telas);
      await c.suppliers.create.execute({ name: 'Hilos', offeredProducts: 'Hilos' });

      expect((await c.suppliers.update.execute(id, { phone: '+573001234567' })).phone).toBe('+573001234567');
      expect((await c.suppliers.list.execute(parseListQuery(SUPPLIER_LIST, { search: 'tel' }))).total).toBe(1);
      expect((await c.suppliers.options.execute()).map((s) => s.name)).toEqual(['Hilos', 'Telas SAS']);

      await c.suppliers.delete.execute(id);
      await expect(c.suppliers.get.execute(id)).rejects.toThrow(new NotFoundError('El proveedor no existe.'));
      await expect(c.suppliers.update.execute(id, {})).rejects.toThrow(NotFoundError);
      await expect(c.suppliers.delete.execute(id)).rejects.toThrow(NotFoundError);
    });
  });

  describe('insumos y pedidos', () => {
    test('el insumo valida su proveedor y su nombre único', async () => {
      expect(await asyncFieldErrorsOf(() => c.supplies.create.execute({ name: 'Hilo', state: 'STOCK', supplierId: 'nada' }))).toEqual({
        supplierId: ['El proveedor no existe.'],
      });

      await c.supplies.create.execute({ name: 'Hilo', state: 'STOCK' });
      await expect(c.supplies.create.execute({ name: 'Hilo', state: 'NO_STOCK' })).rejects.toThrow(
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

    test('los pedidos cuelgan de su insumo y suman al proveedor', async () => {
      const supplier = await c.suppliers.create.execute(telas);
      const supply = await c.supplies.create.execute({ name: 'Hilo', stock: 2, state: 'STOCK', supplierId: supplier.id });

      const order = await c.orders.create.execute(supply.id, { quantity: 5 });
      expect(order).toMatchObject({ supplyId: supply.id, quantity: 5 });
      expect((await c.orders.update.execute(supply.id, order.id, { quantity: 6 })).quantity).toBe(6);
      expect(await c.orders.list.execute(supply.id)).toHaveLength(1);
      expect((await c.supplies.get.execute(supply.id)).ordersCount).toBe(1);
      expect((await c.suppliers.get.execute(supplier.id)).ordersCount).toBe(1);

      await c.orders.delete.execute(supply.id, order.id);
      expect(await c.orders.list.execute(supply.id)).toEqual([]);
    });

    test('un pedido de otro insumo o de un insumo inexistente no se encuentra', async () => {
      const hilo = await c.supplies.create.execute({ name: 'Hilo', state: 'STOCK' });
      const aguja = await c.supplies.create.execute({ name: 'Aguja', state: 'STOCK' });
      const order = await c.orders.create.execute(hilo.id, { quantity: 1 });

      await expect(c.orders.update.execute(aguja.id, order.id, { quantity: 2 })).rejects.toThrow(
        new NotFoundError('El pedido no existe.'),
      );
      await expect(c.orders.delete.execute(aguja.id, order.id)).rejects.toThrow(NotFoundError);
      await expect(c.orders.create.execute('nada', { quantity: 1 })).rejects.toThrow(new NotFoundError('El insumo no existe.'));
      await expect(c.orders.list.execute('nada')).rejects.toThrow(NotFoundError);
      await expect(c.orders.create.execute(hilo.id, { quantity: 0 })).rejects.toThrow(ValidationError);
    });
  });
});
