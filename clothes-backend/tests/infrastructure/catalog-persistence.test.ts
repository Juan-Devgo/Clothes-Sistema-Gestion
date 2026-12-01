import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Product, PRODUCT_LIST } from '@/domain/product/product';
import { Promo, PROMO_LIST } from '@/domain/promo/promo';
import { ForeignKeyError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { FilesystemPhotoStorage } from '@/infrastructure/storage/filesystem-photo-storage';
import { CatalogDao } from '@/infrastructure/persistence/sqlite/dao/catalog-dao';
import { ProductDao } from '@/infrastructure/persistence/sqlite/dao/product-dao';
import { PromoDao } from '@/infrastructure/persistence/sqlite/dao/promo-dao';
import { SqliteCatalogRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-catalog-repository';
import { SqliteProductRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-product-repository';
import { SqlitePromoRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-promo-repository';
import { insertDetail, insertSale, memoryDb } from '../support/sqlite';

const NOW = new Date('2026-07-01T15:00:00.000Z');

let db: Database;
beforeEach(() => {
  db = memoryDb();
});

const products = () => new SqliteProductRepository(new ProductDao(db));
const promos = () => new SqlitePromoRepository(new PromoDao(db));

const product = (id: string, name: string, extra = {}) =>
  Product.create({ name, priceMinor: 1_000_000, stock: 1, ...extra }, { id, now: NOW });

const promo = (id: string, productIds: string[], extra = {}) =>
  Promo.create(
    { name: `Promo ${id}`, discountType: 'percentage', discountValue: 10, validFrom: '2026-07-01', validTo: '2026-07-31', productIds, ...extra },
    { id, now: NOW },
  );

describe('catálogo de categorías', () => {
  test('trae las categorías y subcategorías sembradas, por etiqueta', () => {
    const catalog = new SqliteCatalogRepository(new CatalogDao(db));
    expect(catalog.categories()[0]).toEqual({
      code: 'BAGS',
      label: 'Bolsos',
      description: 'Productos de bolsos, carteras, morrales y relacionados.',
    });
    expect(catalog.subcategories().find((s) => s.code === 'BLOUSE')).toEqual({
      code: 'BLOUSE',
      categoryCode: 'CLOTHES',
      label: 'Blusa',
    });
  });
});

describe('productos', () => {
  test('la vista trae categoría, subcategoría, foto y cuántas promos tiene', () => {
    products().save(product('p-1', 'Blusa', { categoryCode: 'CLOTHES', subcategoryCode: 'BLOUSE' }).withPhoto('p-1-a.png', NOW));
    promos().save(promo('pr-1', ['p-1']));

    expect(products().findView('p-1')).toMatchObject({
      category: { code: 'CLOTHES', label: 'Ropa' },
      subcategory: { code: 'BLOUSE', label: 'Blusa' },
      photoUrl: '/api/products/p-1/photo',
      promosCount: 1,
    });
  });

  test('busca por etiqueta de categoría y ordena por precio', () => {
    products().save(product('p-1', 'Blusa', { categoryCode: 'CLOTHES', priceMinor: 300 }));
    products().save(product('p-2', 'Bolso', { categoryCode: 'BAGS', priceMinor: 100 }));
    products().save(product('p-3', 'Correa', { priceMinor: 200 }));

    const names = (raw: Record<string, string>) =>
      products().list(parseListQuery(PRODUCT_LIST, raw)).data.map((p) => p.name);

    expect(names({ search: 'ropa', fields: 'category' })).toEqual(['Blusa']);
    expect(names({ sort: 'priceMinor' })).toEqual(['Bolso', 'Correa', 'Blusa']);
    expect(products().findView('p-3')).toMatchObject({ category: null, subcategory: null, photoUrl: null });
  });

  test('referencias rotas y productos vendidos', () => {
    expect(() => products().save(product('p-1', 'Blusa', { categoryCode: 'NADA' }))).toThrow(ForeignKeyError);

    products().save(product('p-1', 'Blusa'));
    db.run(`INSERT INTO customers (id, first_name, last_name, phone, created_at, updated_at)
            VALUES ('c-1', 'Ana', 'Pérez', '+571', '${NOW.toISOString()}', '${NOW.toISOString()}')`);
    insertSale(db, 'c-1');
    insertDetail(db, 'p-1');

    expect(() => products().delete('p-1')).toThrow(ForeignKeyError);
  });
});

describe('promociones', () => {
  test('guarda los productos vinculados y los reemplaza al editar', () => {
    products().save(product('p-1', 'Blusa'));
    products().save(product('p-2', 'Falda'));
    const created = promo('pr-1', ['p-1', 'p-2']);
    promos().save(created);

    expect(promos().findById('pr-1')?.toSnapshot().productIds).toEqual(['p-1', 'p-2']);
    expect(promos().findView('pr-1')).toMatchObject({ productIds: ['p-1', 'p-2'], productsCount: 2 });

    promos().save(created.update({ productIds: ['p-2'] }, NOW));
    expect(promos().findById('pr-1')?.toSnapshot().productIds).toEqual(['p-2']);
    expect(products().findView('p-1')?.promosCount).toBe(0);

    expect(() => promos().save(promo('pr-2', ['no-existe']))).toThrow(ForeignKeyError);
    expect(promos().findById('pr-2')).toBeNull();
  });

  test('promos por producto para calcular precios; listado ordenado por descuento', () => {
    products().save(product('p-1', 'Blusa'));
    products().save(product('p-2', 'Falda'));
    promos().save(promo('pr-1', ['p-1'], { discountValue: 30 }));
    promos().save(promo('pr-2', ['p-1', 'p-2'], { discountType: 'fixed', discountValue: 5_000 }));

    const byProduct = promos().pricingByProduct(['p-1']);
    expect([...byProduct.keys()]).toEqual(['p-1']);
    expect(byProduct.get('p-1')?.map((p) => p.id).sort()).toEqual(['pr-1', 'pr-2']);
    expect(promos().pricingByProduct().get('p-2')?.map((p) => p.id)).toEqual(['pr-2']);

    const page = promos().list(parseListQuery(PROMO_LIST, { sort: 'discountValue', dir: 'desc' }));
    expect(page.data.map((p) => p.id)).toEqual(['pr-2', 'pr-1']);

    expect(promos().deleteMany(['pr-1'])).toBe(1);
    expect(products().findView('p-1')?.promosCount).toBe(1);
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
