import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { PhotoStorage } from '@/domain/product/photo';

/** Solo nombres simples con extensión de imagen: nada de rutas ni `..` */
const SAFE_KEY = /^[\w-]+\.(?:jpg|png|gif|webp)$/;

function checked(key: string): string {
  if (!SAFE_KEY.test(key)) throw new Error(`Nombre de foto inválido: ${key}`);
  return key;
}

/** Fotos como archivos en una carpeta local */
export class FilesystemPhotoStorage implements PhotoStorage {
  constructor(private readonly dir: string) {}

  private path(key: string): string {
    return join(this.dir, checked(key));
  }

  async save(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.path(key);
    await mkdir(this.dir, { recursive: true });
    await Bun.write(path, bytes);
  }

  async read(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const file = Bun.file(this.path(key));
    if (!(await file.exists())) return null;
    return new Uint8Array(await file.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}
