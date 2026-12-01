import type { PasswordHasher } from '@/domain/auth/auth-ports';

const ARGON2ID_PREFIX = '$argon2id$';

/**
 * `Bun.password`: argon2id para los hashes nuevos. `verify` reconoce el
 * algoritmo por el prefijo, así que acepta también los bcrypt (`$2…`) de Strapi.
 */
export class BunPasswordHasher implements PasswordHasher {
  hash(plain: string): Promise<string> {
    return Bun.password.hash(plain, { algorithm: 'argon2id' });
  }

  async verify(plain: string, hash: string): Promise<boolean> {
    try {
      return await Bun.password.verify(plain, hash);
    } catch {
      // Hash corrupto o de un algoritmo desconocido: no coincide.
      return false;
    }
  }

  needsRehash(hash: string): boolean {
    return !hash.startsWith(ARGON2ID_PREFIX);
  }
}
