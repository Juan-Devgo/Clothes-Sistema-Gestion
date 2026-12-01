export interface SessionSnapshot {
  id: string;
  userId: string;
  /** Hash del token de la cookie; el token en claro no se guarda */
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface StartSessionProps {
  id: string;
  userId: string;
  tokenHash: string;
  now: Date;
  ttlMs: number;
}

/** Sesión guardada en base: se puede revocar (logout, cambio de contraseña) */
export class Session {
  private constructor(private readonly props: Readonly<SessionSnapshot>) {}

  static start({ id, userId, tokenHash, now, ttlMs }: StartSessionProps): Session {
    return new Session({
      id,
      userId,
      tokenHash,
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      createdAt: now.toISOString(),
    });
  }

  static restore(snapshot: SessionSnapshot): Session {
    return new Session({ ...snapshot });
  }

  isExpired(now: Date): boolean {
    return now.getTime() >= Date.parse(this.props.expiresAt);
  }

  get id(): string {
    return this.props.id;
  }

  get userId(): string {
    return this.props.userId;
  }

  get expiresAt(): string {
    return this.props.expiresAt;
  }

  toSnapshot(): SessionSnapshot {
    return { ...this.props };
  }
}
