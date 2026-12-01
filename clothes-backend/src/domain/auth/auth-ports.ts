/** Hash lento de contraseñas (argon2id). Acepta también los bcrypt heredados de Strapi. */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  /** `false` también si el hash está corrupto */
  verify(plain: string, hash: string): Promise<boolean>;
  /** `true` si el hash usa un algoritmo viejo y conviene rehacerlo al iniciar sesión */
  needsRehash(hash: string): boolean;
}

/** Secretos aleatorios que se entregan al usuario */
export interface SecretGenerator {
  /** Token opaco para la cookie de sesión */
  sessionToken(): string;
  /** Código de 4 dígitos para los correos */
  verificationCode(): string;
}

/**
 * Hash rápido (SHA-256) para guardar tokens y códigos: son aleatorios, así que
 * no necesitan un hash lento; basta con que la base no tenga el valor en claro.
 */
export interface SecretDigest {
  digest(secret: string): string;
  /** Compara en tiempo constante */
  matches(secret: string, digest: string): boolean;
}
