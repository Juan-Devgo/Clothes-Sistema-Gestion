import { contentTypeOf, type PhotoStorage } from '@/domain/product/photo';
import { checkedPhotoKey, normalizeKeyPrefix } from './photo-key';

/**
 * Lo que se usa de un cliente de S3. `Bun.S3Client` lo cumple; los tests lo
 * cambian por un doble.
 */
export interface S3ObjectClient {
  write(path: string, data: Uint8Array, options: { type: string }): Promise<number>;
  file(path: string): { arrayBuffer(): Promise<ArrayBuffer> };
  delete(path: string): Promise<void>;
}

export interface S3PhotoStorageOptions {
  /** Cliente con el bucket, la región y las credenciales ya puestos */
  client: S3ObjectClient;
  /** Carpeta dentro del bucket (`fotos` → `fotos/<clave>`); sin definir, la raíz */
  prefix?: string;
}

/**
 * El objeto no existe. S3 solo responde así (y no `AccessDenied`) si quien lee
 * tiene permiso de listar el bucket (`s3:ListBucket`).
 */
function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'NoSuchKey';
}

/** Fotos como objetos de un bucket de S3 (o de un servicio compatible) */
export class S3PhotoStorage implements PhotoStorage {
  private readonly client: S3ObjectClient;
  private readonly prefix: string;

  constructor({ client, prefix }: S3PhotoStorageOptions) {
    this.client = client;
    this.prefix = normalizeKeyPrefix(prefix);
  }

  private path(key: string): string {
    return `${this.prefix}${checkedPhotoKey(key)}`;
  }

  async save(key: string, bytes: Uint8Array): Promise<void> {
    await this.client.write(this.path(key), bytes, { type: contentTypeOf(key) });
  }

  async read(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const path = this.path(key);
    try {
      return new Uint8Array(await this.client.file(path).arrayBuffer());
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const path = this.path(key);
    try {
      await this.client.delete(path);
    } catch (error) {
      // S3 no falla al borrar lo que no existe; algunos servicios compatibles sí
      if (!isMissing(error)) throw error;
    }
  }
}
