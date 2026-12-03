/**
 * Fotos de productos. Se guardan fuera de la base (solo su clave va en
 * `products.photo_key`) y se reconocen por su contenido: el tipo que declara
 * el cliente no basta para aceptar un archivo.
 */

/**
 * Tamaño máximo de una foto. En Lambda (URL de función) la petición y la
 * respuesta no pasan de 6 MB y una foto viaja en base64 (4/3 de su tamaño):
 * 4 MB son unos 5,6 MB en base64, con margen para cabeceras.
 */
export const MAX_PHOTO_MEGABYTES = 4;
export const MAX_PHOTO_BYTES = MAX_PHOTO_MEGABYTES * 1024 * 1024;

export interface ImageKind {
  extension: 'jpg' | 'png' | 'gif' | 'webp';
  contentType: string;
}

const KINDS: { kind: ImageKind; matches(bytes: Uint8Array): boolean }[] = [
  {
    kind: { extension: 'jpg', contentType: 'image/jpeg' },
    matches: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  },
  {
    kind: { extension: 'png', contentType: 'image/png' },
    matches: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    kind: { extension: 'gif', contentType: 'image/gif' },
    matches: (b) => ascii(b, 0, 4) === 'GIF8',
  },
  {
    kind: { extension: 'webp', contentType: 'image/webp' },
    matches: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
  },
];

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCodePoint(...bytes.subarray(start, end));
}

/** Tipo de imagen según los primeros bytes; `null` si no es una que se acepte */
export function detectImage(bytes: Uint8Array): ImageKind | null {
  return KINDS.find(({ matches }) => matches(bytes))?.kind ?? null;
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = Object.fromEntries(
  KINDS.map(({ kind }) => [kind.extension, kind.contentType]),
);

/** Tipo de contenido de una foto guardada, por la extensión de su clave */
export function contentTypeOf(key: string): string {
  return CONTENT_TYPE_BY_EXTENSION[key.split('.').pop() ?? ''] ?? 'application/octet-stream';
}

/** Ruta de la API que sirve la foto de un producto */
export function photoPath(productId: string): string {
  return `/api/products/${productId}/photo`;
}

/** Dónde viven los archivos. Las claves las genera la aplicación. */
export interface PhotoStorage {
  save(key: string, bytes: Uint8Array): Promise<void>;
  /** `null` si no existe */
  read(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Borrar algo que no existe no es un error */
  delete(key: string): Promise<void>;
}
