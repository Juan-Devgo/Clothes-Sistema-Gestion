import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Product, PRODUCT_LIST } from '@/domain/product/product';
import { Promo, PROMO_LIST } from '@/domain/promo/promo';
import { ForeignKeyError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';
import { describeEachEngine, insertCustomer, insertDetail, insertSale, useTestDatabase } from '../support/engines';

const NOW = new Date('2026-07-01T15:00:00.000Z');

const product = (id: string, name: string, extra = {}) =>
  Product.create({ name, priceMinor: 1_000_000, stock: 1, ...extra }, { id, now: NOW });

const promo = (id: string, productIds: string[], extra = {}) =>
  Promo.create(
    { name: `Promo ${id}`, discountType: 'percentage', discountValue: 10, validFrom: '2026-07-01', validTo: '2026-07-31', productIds, ...extra },
    { id, now: NOW },
  );

describeEachEngine('persistencia del catálogo', (engine) => {
  const db = useTestDatabase(engine);
  const products = () => db().persistence.products;
  const promos = () => db().persistence.promos;

  describe('catálogo de categorías', () => {
    test('trae las categorías y subcategorías sembradas, por etiqueta', async () => {
      const catalog = db().persistence.catalog;
      expect((await catalog.categories())[0]).toEqual({
        code: 'BAGS',
        label: 'Bolsos',
        description: 'Productos de bolsos, carteras, morrales y relacionados.',
      });
      expect((await catalog.subcategories()).find((s) => s.code === 'BLOUSE')).toEqual({
        code: 'BLOUSE',
        categoryCode: 'CLOTHES',
        label: 'Blusa',
      });
    });
  });

  describe('productos', () => {
    test('la vista trae categoría, subcategoría, foto y cuántas promos tiene', async () => {
      await products().save(product('p-1', 'Blusa', { categoryCode: 'CLOTHES', subcategoryCode: 'BLOUSE' }).withPhoto('p-1-a.png', NOW));
      await promos().save(promo('pr-1', ['p-1']));

      expect(await products().findView('p-1')).toMatchObject({
        category: { code: 'CLOTHES', label: 'Ropa' },
        subcategory: { code: 'BLOUSE', label: 'Blusa' },
        photoUrl: '/api/products/p-1/photo',
        promosCount: 1,
      });
    });

    test('busca por etiqueta de categoría y ordena por precio', async () => {
      await products().save(product('p-1', 'Blusa', { categoryCode: 'CLOTHES', priceMinor: 300 }));
      await products().save(product('p-2', 'Bolso', { categoryCode: 'BAGS', priceMinor: 100 }));
      await products().save(product('p-3', 'Correa', { priceMinor: 200 }));

      const names = async (raw: Record<string, string>) =>
        (await products().list(parseListQuery(PRODUCT_LIST, raw))).data.map((p) => p.name);

      expect(await names({ search: 'ropa', fields: 'category' })).toEqual(['Blusa']);
      expect(await names({ sort: 'priceMinor' })).toEqual(['Bolso', 'Correa', 'Blusa']);
      expect(await products().findView('p-3')).toMatchObject({ category: null, subcategory: null, photoUrl: null });
    });

    test('referencias rotas y productos vendidos', async () => {
      await expect(products().save(product('p-1', 'Blusa', { categoryCode: 'NADA' }))).rejects.toThrow(ForeignKeyError);

      await products().save(product('p-1', 'Blusa'));
      await insertCustomer(db(), 'c-1');
      await insertSale(db(), 'c-1');
      await insertDetail(db(), 'p-1');

      await expect(products().delete('p-1')).rejects.toThrow(ForeignKeyError);
    });
  });

  describe('promociones', () => {
    test('guarda los productos vinculados y los reemplaza al editar', async () => {
      await products().save(product('p-1', 'Blusa'));
      await products().save(product('p-2', 'Falda'));
      const created = promo('pr-1', ['p-1', 'p-2']);
      await promos().save(created);

      expect((await promos().findById('pr-1'))?.toSnapshot().productIds).toEqual(['p-1', 'p-2']);
      expect(await promos().findView('pr-1')).toMatchObject({ productIds: ['p-1', 'p-2'], productsCount: 2 });

      await promos().save(created.update({ productIds: ['p-2'] }, NOW));
      expect((await promos().findById('pr-1'))?.toSnapshot().productIds).toEqual(['p-2']);
      expect((await products().findView('p-1'))?.promosCount).toBe(0);

      await expect(promos().save(promo('pr-2', ['no-existe']))).rejects.toThrow(ForeignKeyError);
      expect(await promos().findById('pr-2')).toBeNull();
    });

    test('promos por producto para calcular precios; listado ordenado por descuento', async () => {
      await products().save(product('p-1', 'Blusa'));
      await products().save(product('p-2', 'Falda'));
      await promos().save(promo('pr-1', ['p-1'], { discountValue: 30 }));
      await promos().save(promo('pr-2', ['p-1', 'p-2'], { discountType: 'fixed', discountValue: 5_000 }));

      const byProduct = await promos().pricingByProduct(['p-1']);
      expect([...byProduct.keys()]).toEqual(['p-1']);
      expect(byProduct.get('p-1')?.map((p) => p.id).sort()).toEqual(['pr-1', 'pr-2']);
      expect((await promos().pricingByProduct()).get('p-2')?.map((p) => p.id)).toEqual(['pr-2']);

      const page = await promos().list(parseListQuery(PROMO_LIST, { sort: 'discountValue', dir: 'desc' }));
      expect(page.data.map((p) => p.id)).toEqual(['pr-2', 'pr-1']);

      expect(await promos().deleteMany(['pr-1'])).toBe(1);
      expect((await products().findView('p-1'))?.promosCount).toBe(1);
    });
  });
});

describe('fotos en disco', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clothes-photos-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('guarda, lee y borra; un nombre raro no sale de la carpeta', async () => {
    const storage = new FilesystemPhotoStorage(dir);
    await storage.save('p-1-a.png', new Uint8Array([1, 2, 3]));

    expect(await storage.read('p-1-a.png')).toEqual(new Uint8Array([1, 2, 3]));
    await storage.delete('p-1-a.png');
    expect(await storage.read('p-1-a.png')).toBeNull();
    await storage.delete('p-1-a.png');

    await expect(storage.save('../fuera.png', new Uint8Array([1]))).rejects.toThrow('Nombre de foto inválido');
    await expect(storage.read('a/b.png')).rejects.toThrow('Nombre de foto inválido');
  });
});
