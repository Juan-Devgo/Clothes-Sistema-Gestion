import { describe, expect, test } from 'bun:test';
import { detectImage, MAX_PHOTO_BYTES } from '@/domain/product/photo';
import { Product } from '@/domain/product/product';
import { Promo } from '@/domain/promo/promo';
import { fieldErrorsOf } from '../support/errors';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-05T15:00:00.000Z');
const meta = { id: 'p-1', now: NOW };

describe('Product', () => {
  test('el estado sale del stock y la moneda es COP por defecto', () => {
    const product = Product.create({ name: '  Blusa  ', priceMinor: 5_000_000, stock: 2 }, meta);
    expect(product.toSnapshot()).toMatchObject({
      name: 'Blusa',
      description: '',
      currency: 'COP',
      stock: 2,
      state: 'STOCK',
      categoryCode: null,
      subcategoryCode: null,
      photoKey: null,
    });

    expect(Product.create({ name: 'Falda', priceMinor: 100 }, meta).toSnapshot()).toMatchObject({
      stock: 0,
      state: 'NO_STOCK',
    });
  });

  test('mensajes de validación de la app anterior', () => {
    expect(
      fieldErrorsOf(() =>
        Product.create({ name: 'B', priceMinor: 0, stock: 1.5, currency: 'USD', description: 'x'.repeat(501) }, meta),
      ),
    ).toEqual({
      name: ['El nombre es demasiado corto'],
      priceMinor: ['El precio debe ser mayor a 0'],
      stock: ['El stock debe ser un número entero'],
      currency: ['Por ahora solo se admite la moneda COP.'],
      description: ['La descripción es demasiado larga'],
    });
    expect(fieldErrorsOf(() => Product.create({ name: 'Blusa', priceMinor: 10.5 }, meta))).toEqual({
      priceMinor: ['El precio debe ser un número entero'],
    });
  });

  test('cambiar el stock recalcula el estado, salvo si está retirado', () => {
    const product = Product.create({ name: 'Blusa', priceMinor: 100, stock: 1 }, meta);
    expect(product.update({ stock: 0 }, LATER).toSnapshot().state).toBe('NO_STOCK');

    const retired = product.retire(LATER);
    expect(retired.toSnapshot()).toMatchObject({ state: 'RETIRED', updatedAt: LATER.toISOString() });
    expect(retired.update({ stock: 5 }, LATER).toSnapshot().state).toBe('RETIRED');
    expect(retired.update({ stock: 5 }, LATER).reactivate(LATER).toSnapshot().state).toBe('STOCK');
    expect(retired.reactivate(LATER).toSnapshot().state).toBe('STOCK');
    expect(product.update({ stock: 0 }, LATER).retire(LATER).reactivate(LATER).toSnapshot().state).toBe('NO_STOCK');
  });

  test('la foto se cambia aparte', () => {
    const product = Product.create({ name: 'Blusa', priceMinor: 100 }, meta);
    expect(product.withPhoto('p-1-a.png', LATER).photoKey).toBe('p-1-a.png');
    expect(product.withPhoto('p-1-a.png', LATER).withPhoto(null, LATER).photoKey).toBeNull();
  });
});

describe('fotos', () => {
  const bytes = (...head: number[]) => new Uint8Array([...head, ...new Array(16).fill(0)]);

  test('reconoce la imagen por su contenido, no por lo que dice el cliente', () => {
    expect(detectImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toEqual({ extension: 'jpg', contentType: 'image/jpeg' });
    expect(detectImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.extension).toBe('png');
    expect(detectImage(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))?.extension).toBe('gif');
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(detectImage(webp)?.extension).toBe('webp');

    expect(detectImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectImage(new Uint8Array())).toBeNull();
    expect(MAX_PHOTO_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe('Promo', () => {
  const input = {
    name: 'Madres',
    discountType: 'percentage' as const,
    discountValue: 20,
    validFrom: '2026-07-01',
    validTo: '2026-07-31',
    productIds: ['p-2', 'p-1', 'p-2'],
  };

  test('crea con productos sin repetir, en orden', () => {
    expect(Promo.create(input, { ...meta, id: 'pr-1' }).toSnapshot()).toMatchObject({
      name: 'Madres',
      description: '',
      productIds: ['p-1', 'p-2'],
    });
    expect(Promo.create({ ...input, productIds: undefined }, meta).toSnapshot().productIds).toEqual([]);
  });

  test('mensajes de validación de la app anterior', () => {
    expect(
      fieldErrorsOf(() =>
        Promo.create({ ...input, name: 'M', discountType: 'otro', discountValue: 0, validFrom: '2026-13-01' } as never, meta),
      ),
    ).toEqual({
      name: ['El nombre es demasiado corto'],
      discountType: ['Tipo de descuento inválido'],
      discountValue: ['El valor del descuento debe ser mayor a 0'],
      validFrom: ['El formato de la fecha debe ser YYYY-MM-DD'],
    });
    expect(fieldErrorsOf(() => Promo.create({ ...input, discountValue: 101 }, meta))).toEqual({
      discountValue: ['El porcentaje no puede ser mayor a 100'],
    });
    expect(fieldErrorsOf(() => Promo.create({ ...input, discountValue: 2.5 }, meta))).toEqual({
      discountValue: ['El valor del descuento debe ser un número entero'],
    });
    expect(fieldErrorsOf(() => Promo.create({ ...input, validTo: '2026-06-30' }, meta))).toEqual({
      validTo: ['La fecha final debe ser igual o posterior a la inicial'],
    });
  });

  test('al crear no empieza antes de hoy; al editar, no antes del día en que se creó', () => {
    expect(fieldErrorsOf(() => Promo.create({ ...input, validFrom: '2026-06-30' }, meta))).toEqual({
      validFrom: ['La fecha de inicio no puede ser anterior a hoy'],
    });

    const promo = Promo.create(input, meta);
    expect(promo.update({ validFrom: '2026-07-01' }, LATER).toSnapshot().validFrom).toBe('2026-07-01');
    expect(fieldErrorsOf(() => promo.update({ validFrom: '2026-06-30' }, LATER))).toEqual({
      validFrom: ['La fecha de inicio no puede ser anterior a la fecha de creación de la promoción'],
    });
  });

  test('el tope del porcentaje se revisa con el tipo que queda', () => {
    const fixed = Promo.create({ ...input, discountType: 'fixed', discountValue: 500_000 }, meta);
    expect(fieldErrorsOf(() => fixed.update({ discountType: 'percentage' }, LATER))).toEqual({
      discountValue: ['El porcentaje no puede ser mayor a 100'],
    });
    expect(fixed.update({ discountType: 'percentage', discountValue: 10 }, LATER).toSnapshot()).toMatchObject({
      discountType: 'percentage',
      discountValue: 10,
    });
  });

  test('pricing usa sus datos', () => {
    expect(Promo.create(input, meta).toPricing()).toEqual({
      id: 'p-1',
      name: 'Madres',
      discountType: 'percentage',
      discountValue: 20,
      validFrom: '2026-07-01',
      validTo: '2026-07-31',
    });
  });
});
