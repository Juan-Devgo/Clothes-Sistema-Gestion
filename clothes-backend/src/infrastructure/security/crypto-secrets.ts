import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { SecretDigest, SecretGenerator } from '@/domain/auth/auth-ports';

const TOKEN_BYTES = 32;

/** Aleatorios del sistema operativo y SHA-256 para guardarlos */
export class CryptoSecrets implements SecretGenerator, SecretDigest {
  sessionToken(): string {
    return randomBytes(TOKEN_BYTES).toString('base64url');
  }

  verificationCode(): string {
    return randomInt(0, 10_000).toString().padStart(4, '0');
  }

  digest(secret: string): string {
    return new Bun.CryptoHasher('sha256').update(secret).digest('hex');
  }

  matches(secret: string, digest: string): boolean {
    const expected = Buffer.from(this.digest(secret), 'hex');
    const actual = Buffer.from(digest, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
