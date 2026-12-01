import type { PhotoStorage } from '@/domain/product/photo';

/** Fotos en memoria; `failNextSave` simula que el disco falla */
export class MemoryPhotoStorage implements PhotoStorage {
  readonly files = new Map<string, Uint8Array<ArrayBuffer>>();
  failNextSave = false;

  async save(key: string, bytes: Uint8Array): Promise<void> {
    if (this.failNextSave) {
      this.failNextSave = false;
      throw new Error('disco lleno');
    }
    this.files.set(key, new Uint8Array(bytes));
  }

  async read(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.files.get(key) ?? null;
  }

  async delete(key: string): Promise<void> {
    this.files.delete(key);
  }
}

/** Bytes que empiezan como un PNG */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
