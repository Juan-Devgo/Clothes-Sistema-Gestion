import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Container } from '@/container';
import { ConflictError, ExternalServiceError, NotFoundError } from '@/domain/shared/errors';
import { fieldErrorsOf } from '../support/errors';
import { MemoryPhotoStorage, PNG } from '../support/memory-photo-storage';
import { insertDetail, insertSale } from '../support/sqlite';
import { createTestContainer } from '../support/test-app';

let c: Container;
let db: Database;
let photos: MemoryPhotoStorage;
beforeEach(() => {
  ({ container: c, db, photos } = createTestContainer({ idPrefix: 'x' }));
});

const blusa = { name: 'Blusa', priceMinor: 5_000_000, stock: 2, categoryCode: 'CLOTHES', subcategoryCode: 'BLOUSE' };
const madres = {
  name: 'Madres',
  discountType: 'percentage' as const,
  discountValue: 20,
  validFrom: '2026-07-01',
  validTo: '2026-07-31',
};

function soldProduct(productId: string): void {
  const customer = c.customers.create.execute({ firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' });
  insertSale(db, customer.id);
  insertDetail(db, productId);
}

describe('productos', () => {
  test('CRUD con la vista completa y los mensajes de la app anterior', () => {
    const created = c.products.create.execute(blusa);
    expect(created).toMatchObject({
      name: 'Blusa',
      state: 'STOCK',
      category: { code: 'CLOTHES', label: 'Ropa' },
      subcategory: { code: 'BLOUSE', label: 'Blusa' },
      photoUrl: null,
    });

    expect(() => c.products.create.execute(blusa)).toThrow(
      new ConflictError('Ya existe un producto con ese nombre. Por favor use uno diferente.'),
    );
    expect(c.products.update.execute(created.id, { stock: 0 }).state).toBe('NO_STOCK');
    expect(() => c.products.get.execute('nada')).toThrow(new NotFoundError('Producto no encontrado.'));

    c.products.delete.execute(created.id);
    expect(() => c.products.delete.execute(created.id)).toThrow(NotFoundError);
  });

  test('revisa la categoría y que la subcategoría sea suya', () => {
    expect(fieldErrorsOf(() => c.products.create.execute({ ...blusa, categoryCode: 'NADA' }))).toEqual({
      categoryCode: ['La categoría no existe.'],
    });
    expect(fieldErrorsOf(() => c.products.create.execute({ ...blusa, subcategoryCode: 'NADA' }))).toEqual({
      subcategoryCode: ['La subcategoría no existe.'],
    });
    expect(fieldErrorsOf(() => c.products.create.execute({ ...blusa, categoryCode: 'SHOES' }))).toEqual({
      subcategoryCode: ['La subcategoría no pertenece a la categoría.'],
    });
    expect(fieldErrorsOf(() => c.products.create.execute({ ...blusa, categoryCode: null }))).toEqual({
      subcategoryCode: ['La subcategoría no pertenece a la categoría.'],
    });

    const created = c.products.create.execute(blusa);
    expect(fieldErrorsOf(() => c.products.update.execute(created.id, { categoryCode: 'SHOES' }))).toEqual({
      subcategoryCode: ['La subcategoría no pertenece a la categoría.'],
    });
    expect(c.products.update.execute(created.id, { categoryCode: 'SHOES', subcategoryCode: 'BOOTS' })).toMatchObject({
      subcategory: { code: 'BOOTS', label: 'Botas' },
    });

    expect(c.products.categories.execute()).toHaveLength(8);
    expect(c.products.subcategories.execute().filter((s) => s.categoryCode === 'SHOES')).toHaveLength(4);
  });

  test('retirar y reactivar', () => {
    const created = c.products.create.execute({ ...blusa, stock: 0 });
    expect(c.products.retire.execute(created.id).state).toBe('RETIRED');
    expect(c.products.reactivate.execute(created.id).state).toBe('NO_STOCK');
    expect(() => c.products.retire.execute('nada')).toThrow(new NotFoundError('Producto no encontrado.'));
  });

  test('no se borra un producto vendido, ni solo ni en masa', () => {
    const created = c.products.create.execute(blusa);
    soldProduct(created.id);

    const inUse = new ConflictError('No se puede eliminar un producto con ventas registradas.');
    expect(() => c.products.delete.execute(created.id)).toThrow(inUse);
    expect(() => c.products.deleteMany.execute([created.id])).toThrow(inUse);
    expect(() => c.products.import.execute({ rows: [{ ...blusa, name: 'Falda' }], mode: 'replace', confirm: 1 })).toThrow(
      inUse,
    );
  });

  test('edición masiva del stock recalcula el estado', () => {
    const a = c.products.create.execute(blusa);
    const b = c.products.create.execute({ ...blusa, name: 'Falda' });
    expect(c.products.updateMany.execute({ ids: [a.id, b.id], changes: { stock: 0 } })).toEqual({ updated: 2 });
    expect(c.products.export.execute().map((p) => p.state)).toEqual(['NO_STOCK', 'NO_STOCK']);
  });

  test('opciones para vender: precio del día con la mejor promo vigente', () => {
    const product = c.products.create.execute(blusa);
    c.products.create.execute({ ...blusa, name: 'Falda', priceMinor: 1_000_000 });
    c.promos.create.execute({ ...madres, productIds: [product.id] });
    c.promos.create.execute({
      ...madres,
      name: 'Fijo',
      discountType: 'fixed',
      discountValue: 500_000,
      productIds: [product.id],
    });

    const [first, second] = c.products.options.execute();
    expect(first).toMatchObject({
      id: product.id,
      name: 'Blusa',
      pricing: { basePrice: 5_000_000, finalPrice: 4_000_000, discount: 1_000_000, promo: { name: 'Madres' } },
    });
    expect(second).toMatchObject({ name: 'Falda', pricing: { finalPrice: 1_000_000, promo: null } });

    // El 1 de agosto ya no hay promo
    expect(c.products.options.execute('2026-08-01')[0]?.pricing).toMatchObject({ finalPrice: 5_000_000, promo: null });
    expect(fieldErrorsOf(() => c.products.options.execute('ayer'))).toEqual({
      date: ['El formato de la fecha debe ser YYYY-MM-DD'],
    });
  });
});

describe('fotos de productos', () => {
  test('sube, reemplaza (borrando la anterior), lee y quita', async () => {
    const product = c.products.create.execute(blusa);

    const withPhoto = await c.products.setPhoto.execute(product.id, PNG);
    expect(withPhoto.photoUrl).toBe(`/api/products/${product.id}/photo`);
    const [firstKey] = [...photos.files.keys()];
    expect(firstKey).toMatch(new RegExp(`^${product.id}-.+\\.png$`));

    await c.products.setPhoto.execute(product.id, PNG);
    expect(photos.files.size).toBe(1);
    expect(photos.files.has(firstKey ?? '')).toBe(false);

    expect(await c.products.getPhoto.execute(product.id)).toEqual({ bytes: PNG, contentType: 'image/png' });

    expect((await c.products.removePhoto.execute(product.id)).photoUrl).toBeNull();
    expect(photos.files.size).toBe(0);
    await expect(c.products.getPhoto.execute(product.id)).rejects.toThrow(new NotFoundError('El producto no tiene foto.'));
  });

  test('solo imágenes de hasta 5MB, y solo de productos que existen', async () => {
    const product = c.products.create.execute(blusa);
    const svg = new TextEncoder().encode('<svg/>');

    await expect(c.products.setPhoto.execute(product.id, svg)).rejects.toMatchObject({
      fieldErrors: { photo: ['El archivo debe ser una imagen (jpg, png, webp, etc.)'] },
    });
    const huge = new Uint8Array(5 * 1024 * 1024 + 1);
    huge.set(PNG);
    await expect(c.products.setPhoto.execute(product.id, huge)).rejects.toMatchObject({
      fieldErrors: { photo: ['La imagen no debe superar los 5MB'] },
    });
    await expect(c.products.setPhoto.execute('nada', PNG)).rejects.toThrow(new NotFoundError('Producto no encontrado.'));
    expect(photos.files.size).toBe(0);
  });

  test('si el disco falla, el producto queda como estaba', async () => {
    const product = c.products.create.execute(blusa);
    photos.failNextSave = true;

    await expect(c.products.setPhoto.execute(product.id, PNG)).rejects.toThrow(
      new ExternalServiceError('No se pudo subir la imagen. Intente de nuevo.'),
    );
    expect(c.products.get.execute(product.id).photoUrl).toBeNull();
  });

  test('borrar productos borra sus fotos; si el borrado falla, las conserva', async () => {
    const a = c.products.create.execute(blusa);
    const b = c.products.create.execute({ ...blusa, name: 'Falda' });
    await c.products.setPhoto.execute(a.id, PNG);
    await c.products.setPhoto.execute(b.id, PNG);

    soldProduct(b.id);
    expect(() => c.products.deleteMany.execute([a.id, b.id])).toThrow(ConflictError);
    expect(photos.files.size).toBe(2);

    c.products.delete.execute(a.id);
    await Bun.sleep(0);
    expect(photos.files.size).toBe(1);
  });
});

describe('promociones', () => {
  test('CRUD con sus productos', () => {
    const product = c.products.create.execute(blusa);
    const created = c.promos.create.execute({ ...madres, productIds: [product.id] });
    expect(created).toMatchObject({ name: 'Madres', productIds: [product.id], productsCount: 1 });
    expect(c.products.get.execute(product.id).promosCount).toBe(1);

    expect(c.promos.update.execute(created.id, { productIds: [] })).toMatchObject({ productIds: [], productsCount: 0 });
    expect(fieldErrorsOf(() => c.promos.update.execute(created.id, { productIds: ['nada'] }))).toEqual({
      productIds: ['Uno de los productos no existe.'],
    });
    expect(c.promos.get.execute(created.id).productIds).toEqual([]);

    c.promos.delete.execute(created.id);
    expect(() => c.promos.get.execute(created.id)).toThrow(new NotFoundError('La promoción no existe.'));
  });

  test('edición masiva de vigencia y borrado masivo', () => {
    const a = c.promos.create.execute(madres);
    const b = c.promos.create.execute({ ...madres, name: 'Padres' });

    expect(c.promos.updateMany.execute({ ids: [a.id, b.id], changes: { validTo: '2026-08-15' } })).toEqual({ updated: 2 });
    expect(c.promos.export.execute().map((p) => p.validTo)).toEqual(['2026-08-15', '2026-08-15']);
    expect(c.promos.deleteMany.execute([a.id, b.id])).toEqual({ deleted: 2 });
  });

  test('una promo borrada no cambia el precio ya vendido', () => {
    const product = c.products.create.execute(blusa);
    const promo = c.promos.create.execute({ ...madres, productIds: [product.id] });
    soldProduct(product.id);
    db.run(`UPDATE product_details SET promo_id = '${promo.id}'`);

    c.promos.delete.execute(promo.id);
    expect(db.query('SELECT promo_id, unit_price_minor FROM product_details').get()).toEqual({
      promo_id: null,
      unit_price_minor: 100,
    });
  });
});
