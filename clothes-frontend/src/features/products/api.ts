import { queryOptions } from '@tanstack/react-query';
import { catalogQuery } from '@/lib/api/catalog';
import { api } from '@/lib/api/client';
import { dataOf, resourceApi } from '@/lib/api/resource';
import type { DataResponse } from '@/lib/api/types';
import { textCell, type ExcelSpec } from '@/lib/excel';
import type { CurrencyCode } from '@/lib/format';

export type ProductState = 'STOCK' | 'NO_STOCK' | 'RETIRED';

export const PRODUCT_STATES: Record<ProductState, string> = {
  STOCK: 'Con Stock',
  NO_STOCK: 'Sin Stock',
  RETIRED: 'Retirado',
};

interface Labeled {
  code: string;
  label: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  /** Precio de lista en unidades mínimas */
  priceMinor: number;
  currency: CurrencyCode;
  stock: number;
  state: ProductState;
  categoryCode: string | null;
  subcategoryCode: string | null;
  category: Labeled | null;
  subcategory: Labeled | null;
  /** Ruta de la API que sirve la foto */
  photoUrl: string | null;
  promosCount: number;
  createdAt: string;
}

/** La moneda no se manda: la API usa COP, la única habilitada */
export interface ProductInput {
  name: string;
  priceMinor?: number;
  stock?: number;
  description: string;
  categoryCode: string;
  subcategoryCode: string;
}

export interface Category extends Labeled {
  description: string;
}

export interface Subcategory extends Labeled {
  categoryCode: string;
}

const MINOR_PER_MAJOR = 100;
/** Igual que el backend: la URL de la función Lambda limita la petición a 6 MB y la foto viaja en base64 */
export const MAX_PHOTO_MEGABYTES = 4;
export const MAX_PHOTO_BYTES = MAX_PHOTO_MEGABYTES * 1024 * 1024;

const base = resourceApi<Product, ProductInput>('/products');
const one = (id: string) => `/products/${encodeURIComponent(id)}`;
const product = (request: Promise<DataResponse<Product>>) => request.then(dataOf);

export const productsApi = {
  ...base,
  retire: (id: string) => product(api.post(`${one(id)}/retire`)),
  reactivate: (id: string) => product(api.post(`${one(id)}/reactivate`)),
  /** La foto va cruda, con su `Content-Type` */
  setPhoto: (id: string, photo: Blob) => product(api.put(`${one(id)}/photo`, photo)),
  removePhoto: (id: string) => product(api.delete(`${one(id)}/photo`)),
};

/** Precio con la mejor promoción vigente del día */
export interface Pricing {
  basePrice: number;
  finalPrice: number;
  discount: number;
  promo: { id: string; name: string; discountType: 'percentage' | 'fixed'; discountValue: number } | null;
  hasDiscount: boolean;
  currency: CurrencyCode;
}

/** Todos los productos, por nombre, para los selectores de promociones y ventas */
export interface ProductOption extends Omit<Product, 'description' | 'category' | 'subcategory' | 'photoUrl' | 'promosCount'> {
  pricing: Pricing;
}

export const productOptionsQuery = queryOptions({
  queryKey: [...base.key, 'options'],
  queryFn: ({ signal }) => api.get<DataResponse<ProductOption[]>>('/products/options', { signal }).then(dataOf),
});

export const categoriesQuery = catalogQuery<Category>('/products/categories');
export const subcategoriesQuery = catalogQuery<Subcategory>('/products/subcategories');

/** Pesos del formulario o del Excel a unidades mínimas; vacío → sin valor */
export function toMinor(value: unknown): number | undefined {
  const text = textCell(value);
  if (text === null) return undefined;
  return Math.round(Number(text.replace(',', '.')) * MINOR_PER_MAJOR);
}

export const toMajor = (minor: number) => minor / MINOR_PER_MAJOR;

const byLabelOrCode = <E extends Labeled>(entries: readonly E[], value: string) => {
  const wanted = value.toLowerCase();
  return entries.find((entry) => entry.label.toLowerCase() === wanted || entry.code.toLowerCase() === wanted);
};

const optionalText = (cell: unknown) => textCell(cell) ?? undefined;

/**
 * Columnas de la plantilla `products.xlsx` de la app anterior. Categoría y
 * subcategoría se escriben por su nombre; lo que no se reconoce se manda tal
 * cual para que la API diga cuál no existe.
 */
export function productsExcel(categories: readonly Category[], subcategories: readonly Subcategory[]): ExcelSpec<Product> {
  const labelOf = (entries: readonly Labeled[], code: unknown) =>
    typeof code === 'string' ? (entries.find((entry) => entry.code === code)?.label ?? code) : null;

  return {
    entity: 'Producto',
    plural: 'productos',
    columns: [
      { header: 'Nombre', key: 'name', width: 28 },
      { header: 'Stock', key: 'stock', parse: (cell) => (textCell(cell) === null ? undefined : Number(cell)) },
      {
        header: 'Precio',
        key: 'priceMinor',
        value: (row) => (typeof row.priceMinor === 'number' ? toMajor(row.priceMinor) : row.priceMinor),
        parse: toMinor,
      },
      { header: 'Moneda', key: 'currency', parse: optionalText },
      {
        header: 'Categoría',
        key: 'categoryCode',
        value: (row) => labelOf(categories, row.categoryCode),
        parse: (cell) => {
          const text = textCell(cell);
          return text === null ? null : (byLabelOrCode(categories, text)?.code ?? text);
        },
      },
      { header: 'Subcategoría', key: 'subcategoryCode', value: (row) => labelOf(subcategories, row.subcategoryCode) },
      { header: 'Descripción', key: 'description', width: 48 },
    ],
    // Una subcategoría se busca dentro de su categoría: hay nombres repetidos.
    prepare: (record) => {
      const text = record.subcategoryCode;
      if (typeof text !== 'string') return record;
      const own = subcategories.filter((entry) => entry.categoryCode === record.categoryCode);
      return { ...record, subcategoryCode: (byLabelOrCode(own, text) ?? byLabelOrCode(subcategories, text))?.code ?? text };
    },
  };
}
