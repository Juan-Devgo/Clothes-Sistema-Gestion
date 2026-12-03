import type { ProductState } from '@/domain/catalog/states';
import type { DiscountType } from '@/domain/pricing/pricing';
import type { PRODUCT_LIST } from '@/domain/product/product';
import type { PROMO_LIST } from '@/domain/promo/promo';
import type { CurrencyCode } from '@/domain/shared/money';
import type { Awaitable } from '../statement-runner';
import type { CrudDaoPort } from './table';

export interface CategoryRow {
  code: string;
  label: string;
  description: string;
}

export interface SubcategoryRow {
  code: string;
  category_code: string;
  label: string;
}

/** `product_categories` y `product_subcategories`, por etiqueta sin mayúsculas */
export interface CatalogDaoPort {
  categories(): Awaitable<CategoryRow[]>;
  subcategories(): Awaitable<SubcategoryRow[]>;
}

export interface ProductRow {
  id: string;
  name: string;
  description: string;
  price_minor: number;
  currency: CurrencyCode;
  stock: number;
  state: ProductState;
  category_code: string | null;
  subcategory_code: string | null;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductViewRow extends ProductRow {
  category_label: string | null;
  subcategory_label: string | null;
  promos_count: number;
}

export const PRODUCT_COLUMNS = [
  'id',
  'name',
  'description',
  'price_minor',
  'currency',
  'stock',
  'state',
  'category_code',
  'subcategory_code',
  'photo_key',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof ProductRow)[];

export type ProductSearch = (typeof PRODUCT_LIST.searchable)[number];
export type ProductSort = (typeof PRODUCT_LIST.sortable)[number];

export type ProductDaoPort = CrudDaoPort<ProductRow, ProductViewRow, ProductSearch, ProductSort>;

export interface PromoRow {
  id: string;
  name: string;
  description: string;
  discount_type: DiscountType;
  discount_value: number;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface PromoViewRow extends PromoRow {
  /** JSON: ids de los productos, ordenados */
  product_ids: string;
  products_count: number;
}

/** Promoción de un producto, para calcular su precio */
export interface ProductPromoRow extends PromoRow {
  product_id: string;
}

export const PROMO_COLUMNS = [
  'id',
  'name',
  'description',
  'discount_type',
  'discount_value',
  'valid_from',
  'valid_to',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof PromoRow)[];

export type PromoSearch = (typeof PROMO_LIST.searchable)[number];
export type PromoSort = (typeof PROMO_LIST.sortable)[number];

/** `promos` y sus productos (`product_promos`) */
export interface PromoDaoPort extends CrudDaoPort<PromoRow, PromoViewRow, PromoSearch, PromoSort> {
  /** La fila y sus productos, juntos y atómicos: si un producto no existe no queda nada a medias */
  save(row: PromoRow, productIds: readonly string[]): Awaitable<void>;
  /** Ids de los productos de la promoción, ordenados */
  productIds(promoId: string): Awaitable<string[]>;
  /** Promociones de todos los productos, o solo de `productIds`, por producto y antigüedad */
  byProduct(productIds?: readonly string[]): Awaitable<ProductPromoRow[]>;
}
