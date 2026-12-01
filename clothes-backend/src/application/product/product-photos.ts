import { contentTypeOf, detectImage, MAX_PHOTO_BYTES, type PhotoStorage } from '@/domain/product/photo';
import type { Product, ProductView } from '@/domain/product/product';
import type { ProductRepository } from '@/domain/product/product-repository';
import { ExternalServiceError, NotFoundError, ValidationError } from '@/domain/shared/errors';
import type { Clock, IdGenerator } from '@/domain/shared/ports';
import { entityOf, viewOf } from '../shared/crud';

export const productNotFound = () => new NotFoundError('Producto no encontrado.');

const module = (products: ProductRepository) => ({ repository: products, notFound: productNotFound });

/**
 * Borra archivos sin esperar: si falla, el archivo queda huérfano pero el
 * usuario ya tiene su respuesta. Se registra para limpiarlo a mano.
 */
export function discardPhotos(photos: PhotoStorage, keys: (string | null)[]): void {
  for (const key of keys) {
    if (key === null) continue;
    photos.delete(key).catch((error: unknown) => console.error(`No se pudo borrar la foto ${key}`, error));
  }
}

function checkImage(bytes: Uint8Array) {
  if (bytes.length > MAX_PHOTO_BYTES) throw new ValidationError({ photo: ['La imagen no debe superar los 5MB'] });
  const kind = detectImage(bytes);
  if (!kind) throw new ValidationError({ photo: ['El archivo debe ser una imagen (jpg, png, webp, etc.)'] });
  return kind;
}

/**
 * Sube o reemplaza la foto. Primero se escribe el archivo y luego la base; la
 * foto anterior se borra solo cuando la nueva ya quedó guardada.
 */
export class SetProductPhoto {
  constructor(
    private readonly products: ProductRepository,
    private readonly photos: PhotoStorage,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(productId: string, bytes: Uint8Array): Promise<ProductView> {
    const kind = checkImage(bytes);
    entityOf(module(this.products), productId);

    const key = `${productId}-${this.ids.next()}.${kind.extension}`;
    try {
      await this.photos.save(key, bytes);
    } catch (error) {
      throw new ExternalServiceError('No se pudo subir la imagen. Intente de nuevo.', { cause: error });
    }

    // El producto se vuelve a leer: pudo cambiar (o borrarse) mientras se escribía el archivo
    let previous: Product;
    try {
      previous = entityOf(module(this.products), productId);
      this.products.save(previous.withPhoto(key, this.clock.now()));
    } catch (error) {
      discardPhotos(this.photos, [key]);
      throw error;
    }

    discardPhotos(this.photos, [previous.photoKey]);
    return viewOf(module(this.products), productId);
  }
}

export class RemoveProductPhoto {
  constructor(
    private readonly products: ProductRepository,
    private readonly photos: PhotoStorage,
    private readonly clock: Clock,
  ) {}

  execute(productId: string): ProductView {
    const product = entityOf(module(this.products), productId);
    this.products.save(product.withPhoto(null, this.clock.now()));
    discardPhotos(this.photos, [product.photoKey]);
    return viewOf(module(this.products), productId);
  }
}

export interface PhotoFile {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
}

export class GetProductPhoto {
  constructor(
    private readonly products: ProductRepository,
    private readonly photos: PhotoStorage,
  ) {}

  async execute(productId: string): Promise<PhotoFile> {
    const { photoKey } = entityOf(module(this.products), productId);
    const bytes = photoKey === null ? null : await this.photos.read(photoKey);
    if (photoKey === null || bytes === null) throw new NotFoundError('El producto no tiene foto.');
    return { bytes, contentType: contentTypeOf(photoKey) };
  }
}
