import type { CatalogRepository } from '@/domain/product/catalog';
import type { PhotoStorage } from '@/domain/product/photo';
import { Product, type ProductSnapshot, type UpdateProductInput } from '@/domain/product/product';
import type { ProductRepository } from '@/domain/product/product-repository';
import type { PromoRepository } from '@/domain/promo/promo-repository';
import { resolveProductPricing, type PromoPricing } from '@/domain/pricing/pricing';
import { day } from '@/domain/shared/fields';
import type { Clock } from '@/domain/shared/ports';
import { parseOrThrow } from '@/domain/shared/validation';
import * as z from 'zod';
import { bulkUseCases } from '../shared/bulk';
import { crudUseCases, entityOf, viewOf, type UseCaseDeps } from '../shared/crud';
import { deleteErrors, saveErrors } from '../shared/errors';
import { ProductCatalog } from './product-catalog';
import { discardPhotos, GetProductPhoto, productNotFound, RemoveProductPhoto, SetProductPhoto } from './product-photos';

/** Producto con su precio del día, para elegirlo al vender */
export interface ProductOption extends Omit<ProductSnapshot, 'photoKey' | 'description'> {
  pricing: PromoPricing;
}

const optionsQuery = z.object({ date: day.optional() });

/** Todos los productos, por nombre, con la mejor promoción vigente ese día (hoy por defecto) */
export class ListProductOptions {
  constructor(
    private readonly products: ProductRepository,
    private readonly promos: PromoRepository,
    private readonly clock: Clock,
  ) {}

  async execute(date?: string): Promise<ProductOption[]> {
    const on = parseOrThrow(optionsQuery, { date }).date ?? this.clock.now();
    const promosByProduct = await this.promos.pricingByProduct();

    return (await this.products.findAll()).map((product) => {
      const { photoKey: _photo, description: _description, ...snapshot } = product.toSnapshot();
      const pricing = resolveProductPricing(
        { price: snapshot.priceMinor, currency: snapshot.currency, promos: promosByProduct.get(snapshot.id) ?? [] },
        on,
      );
      return { ...snapshot, pricing };
    });
  }
}

/** Retirar o volver a poner a la venta */
class ChangeProductState {
  constructor(
    private readonly products: ProductRepository,
    private readonly clock: Clock,
    private readonly change: (product: Product, now: Date) => Product,
  ) {}

  async execute(productId: string) {
    const module = { repository: this.products, notFound: productNotFound };
    await this.products.save(this.change(await entityOf(module, productId), this.clock.now()));
    return viewOf(module, productId);
  }
}

export interface ProductDeps extends UseCaseDeps {
  products: ProductRepository;
  promos: PromoRepository;
  catalog: CatalogRepository;
  photos: PhotoStorage;
}

/** Borrar productos borra sus fotos; un producto vendido no se puede borrar */
export function buildProductUseCases({ products, promos, catalog: catalogRepository, photos, ...deps }: ProductDeps) {
  const catalog = new ProductCatalog(catalogRepository);
  const module = {
    repository: products,
    create: (input: Parameters<typeof Product.create>[0], meta: Parameters<typeof Product.create>[1]) =>
      catalog.check(Product.create(input, meta)),
    update: (product: Product, changes: UpdateProductInput, now: Date) => catalog.check(product.update(changes, now)),
    notFound: productNotFound,
    saveErrors: saveErrors({
      duplicate: 'Ya existe un producto con ese nombre. Por favor use uno diferente.',
      reference: { categoryCode: 'La categoría no existe.' },
    }),
    deleteErrors: deleteErrors('No se puede eliminar un producto con ventas registradas.'),
    onDeleted: (deleted: Product[]) => discardPhotos(photos, deleted.map((product) => product.photoKey)),
  };

  return {
    ...crudUseCases(module, deps),
    ...bulkUseCases(module, deps),
    options: new ListProductOptions(products, promos, deps.clock),
    categories: { execute: () => catalog.categories() },
    subcategories: { execute: () => catalog.subcategories() },
    retire: new ChangeProductState(products, deps.clock, (product, now) => product.retire(now)),
    reactivate: new ChangeProductState(products, deps.clock, (product, now) => product.reactivate(now)),
    setPhoto: new SetProductPhoto(products, photos, deps.ids, deps.clock),
    removePhoto: new RemoveProductPhoto(products, photos, deps.clock),
    getPhoto: new GetProductPhoto(products, photos),
  };
}
