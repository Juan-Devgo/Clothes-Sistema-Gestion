import * as z from 'zod';
import type { ProductState } from '@/domain/catalog/states';
import { changedProps, Entity, newProps, type EntityMeta, type EntitySnapshot } from '@/domain/shared/entity';
import { nullable, text } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';
import { currencyInput, type CurrencyCode, type Minor } from '@/domain/shared/money';

export interface ProductSnapshot extends EntitySnapshot {
  name: string;
  description: string;
  /** Precio de lista */
  priceMinor: Minor;
  currency: CurrencyCode;
  stock: number;
  state: ProductState;
  categoryCode: string | null;
  subcategoryCode: string | null;
  photoKey: string | null;
}

export interface ProductView extends Omit<ProductSnapshot, 'photoKey'> {
  category: { code: string; label: string } | null;
  subcategory: { code: string; label: string } | null;
  /** Ruta de la API que sirve la foto, o `null` si no tiene */
  photoUrl: string | null;
  promosCount: number;
}

export interface CreateProductInput {
  name: string;
  priceMinor: number;
  currency?: string;
  description?: string | null;
  stock?: number;
  categoryCode?: string | null;
  subcategoryCode?: string | null;
}

export type UpdateProductInput = Partial<CreateProductInput>;

/** `category` y `subcategory` buscan en la etiqueta visible */
export const PRODUCT_LIST = listSpec(
  ['name', 'category', 'subcategory'],
  ['name', 'priceMinor', 'stock', 'state', 'createdAt'],
);

// Mismas reglas y mensajes que `clothes/types/product/schemas.ts`
const createSchema = z.object({
  name: text(2, 100, { short: 'El nombre es demasiado corto', long: 'El nombre es demasiado largo' }),
  priceMinor: z
    .number('El precio debe ser un número')
    .refine(Number.isInteger, 'El precio debe ser un número entero')
    .positive('El precio debe ser mayor a 0'),
  currency: currencyInput(),
  description: z
    .string('Debe ser texto')
    .trim()
    .max(500, 'La descripción es demasiado larga')
    .nullish()
    .transform((value) => value ?? ''),
  stock: z
    .number('El stock debe ser un número')
    .refine(Number.isInteger, 'El stock debe ser un número entero')
    .min(0, 'El stock no puede ser negativo')
    .default(0),
  categoryCode: nullable(z.string()),
  subcategoryCode: nullable(z.string()),
});
const updateSchema = createSchema.partial();

/** Con stock está disponible; sin stock, agotado */
function stateForStock(stock: number): ProductState {
  return stock > 0 ? 'STOCK' : 'NO_STOCK';
}

export class Product extends Entity<ProductSnapshot> {
  static create(input: CreateProductInput, meta: EntityMeta): Product {
    const props = newProps(createSchema, input, meta);
    return new Product({ ...props, state: stateForStock(props.stock), photoKey: null });
  }

  static restore(snapshot: ProductSnapshot): Product {
    return new Product({ ...snapshot });
  }

  get photoKey(): string | null {
    return this.props.photoKey;
  }

  /** Cambiar el stock recalcula el estado, salvo que el producto esté retirado */
  update(changes: UpdateProductInput, now: Date): Product {
    const next = changedProps(this.props, updateSchema, changes, now);
    if (changes.stock !== undefined && next.state !== 'RETIRED') next.state = stateForStock(next.stock);
    return new Product(next);
  }

  retire(now: Date): Product {
    return new Product({ ...this.props, state: 'RETIRED', updatedAt: now.toISOString() });
  }

  /** Vuelve a la venta según su stock */
  reactivate(now: Date): Product {
    return new Product({ ...this.props, state: stateForStock(this.props.stock), updatedAt: now.toISOString() });
  }

  withPhoto(photoKey: string | null, now: Date): Product {
    return new Product({ ...this.props, photoKey, updatedAt: now.toISOString() });
  }
}
