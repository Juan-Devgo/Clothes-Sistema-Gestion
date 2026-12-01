export const AUTH_CODE_PURPOSES = ['REGISTER', 'RESET_PASSWORD'] as const;

export type AuthCodePurpose = (typeof AUTH_CODE_PURPOSES)[number];

/** Vigencia de un código: la misma de la app anterior */
export const AUTH_CODE_TTL_MS = 15 * 60_000;

/** Intentos fallidos tras los cuales el código deja de servir */
export const AUTH_CODE_MAX_ATTEMPTS = 5;

export interface AuthCodeSnapshot {
  id: string;
  email: string;
  purpose: AuthCodePurpose;
  /** Solo el hash: el código en claro viaja por correo y no se guarda */
  codeHash: string;
  attempts: number;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface IssueAuthCodeProps {
  id: string;
  email: string;
  purpose: AuthCodePurpose;
  codeHash: string;
  now: Date;
  ttlMs?: number;
}

/** Código de un solo uso para aprobar un registro o cambiar la contraseña */
export class AuthCode {
  private constructor(private readonly props: Readonly<AuthCodeSnapshot>) {}

  static issue({ id, email, purpose, codeHash, now, ttlMs = AUTH_CODE_TTL_MS }: IssueAuthCodeProps): AuthCode {
    return new AuthCode({
      id,
      email: email.toLowerCase(),
      purpose,
      codeHash,
      attempts: 0,
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      usedAt: null,
      createdAt: now.toISOString(),
    });
  }

  static restore(snapshot: AuthCodeSnapshot): AuthCode {
    return new AuthCode({ ...snapshot });
  }

  /** Sin usar, sin vencer y con intentos disponibles */
  isUsable(now: Date): boolean {
    return (
      this.props.usedAt === null &&
      now.getTime() < Date.parse(this.props.expiresAt) &&
      this.props.attempts < AUTH_CODE_MAX_ATTEMPTS
    );
  }

  withFailedAttempt(): AuthCode {
    return new AuthCode({ ...this.props, attempts: this.props.attempts + 1 });
  }

  markUsed(now: Date): AuthCode {
    return new AuthCode({ ...this.props, usedAt: now.toISOString() });
  }

  get id(): string {
    return this.props.id;
  }

  get codeHash(): string {
    return this.props.codeHash;
  }

  get expiresAt(): string {
    return this.props.expiresAt;
  }

  toSnapshot(): AuthCodeSnapshot {
    return { ...this.props };
  }
}
