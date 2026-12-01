import { describe, expect, test } from 'bun:test';
import { Order } from '@/domain/supply/order';
import { Supplier } from '@/domain/supplier/supplier';
import { Supply } from '@/domain/supply/supply';
import { fieldErrorsOf } from '../support/errors';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');
const meta = { id: 'sup-1', now: NOW };

describe('Supplier', () => {
  test('recorta, pasa el correo a minúsculas y deja en null lo vacío', () => {
    const supplier = Supplier.create(
      { name: '  Telas SAS ', phone: '', email: ' Ventas@Telas.CO ', offeredProducts: ' Telas ', locationId: '' },
      meta,
    );

    expect(supplier.toSnapshot()).toEqual({
      id: 'sup-1',
      name: 'Telas SAS',
      phone: null,
      email: 'ventas@telas.co',
      offeredProducts: 'Telas',
      locationId: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  test('valida con los mensajes de la app anterior', () => {
    const errors = fieldErrorsOf(() =>
      Supplier.create({ name: 'T', phone: '3001234567', email: 'no-es-correo', offeredProducts: 'x' }, meta),
    );

    expect(errors).toEqual({
      name: ['El nombre es demasiado corto'],
      phone: ['El teléfono debe estar en formato E.164 (ej: +573001234567)'],
      email: ['Correo electrónico inválido'],
      offeredProducts: ['Describe brevemente los productos ofrecidos'],
    });
    expect(fieldErrorsOf(() => Supplier.create({} as never, meta))).toEqual({
      name: ['Campo requerido'],
      offeredProducts: ['Campo requerido'],
    });
  });

  test('update solo cambia lo que viene, null borra y no toca el original', () => {
    const original = Supplier.create(
      { name: 'Telas SAS', phone: '+573001234567', offeredProducts: 'Telas' },
      meta,
    );
    const updated = original.update({ phone: null, locationId: 'loc-1' }, LATER);

    expect(updated.toSnapshot()).toMatchObject({
      name: 'Telas SAS',
      phone: null,
      locationId: 'loc-1',
      updatedAt: LATER.toISOString(),
      createdAt: NOW.toISOString(),
    });
    expect(original.toSnapshot().phone).toBe('+573001234567');
    expect(fieldErrorsOf(() => original.update({ name: '' }, LATER)).name).toEqual(['El nombre es demasiado corto']);
  });
});

describe('Supply', () => {
  test('stock por defecto 0 y estado obligatorio', () => {
    const supply = Supply.create({ name: 'Hilo', state: 'STOCK' }, meta);
    expect(supply.toSnapshot()).toMatchObject({ name: 'Hilo', stock: 0, state: 'STOCK', supplierId: null });

    expect(fieldErrorsOf(() => Supply.create({ name: 'Hilo', stock: -1.5, state: 'OTRO' } as never, meta))).toEqual({
      stock: ['El stock debe ser un número entero', 'El stock no puede ser negativo'],
      state: ['El estado es requerido'],
    });
  });

  test('update cambia proveedor y estado', () => {
    const supply = Supply.create({ name: 'Hilo', stock: 3, state: 'STOCK', supplierId: 'sp-1' }, meta);

    expect(supply.update({ state: 'NO_STOCK', supplierId: null }, LATER).toSnapshot()).toMatchObject({
      stock: 3,
      state: 'NO_STOCK',
      supplierId: null,
    });
  });
});

describe('Order', () => {
  test('pertenece al insumo y trae al menos una unidad', () => {
    const order = Order.create({ quantity: 4 }, { id: 'ord-1', now: NOW, supplyId: 'su-1' });
    expect(order.toSnapshot()).toEqual({
      id: 'ord-1',
      supplyId: 'su-1',
      quantity: 4,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });

    expect(fieldErrorsOf(() => order.update({ quantity: 0 }, LATER)).quantity).toEqual([
      'El pedido debe traer al menos una unidad',
    ]);
    expect(order.update({ quantity: 9 }, LATER).toSnapshot().quantity).toBe(9);
  });
});
