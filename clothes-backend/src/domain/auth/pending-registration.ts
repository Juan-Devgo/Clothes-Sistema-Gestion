import { AUTH_CODE_TTL_MS } from './auth-code';
import { User } from './user';

export interface PendingRegistrationSnapshot {
  id: string;
  username: string;
  email: string;
  /** Hash de la contraseña elegida. Reemplaza la cookie cifrada de la app anterior. */
  passwordHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface CreatePendingRegistrationProps {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  now: Date;
  ttlMs?: number;
}

/** Registro a la espera del código que aprueba el administrador */
export class PendingRegistration {
  private constructor(private readonly props: Readonly<PendingRegistrationSnapshot>) {}

  static create({ id, username, email, passwordHash, now, ttlMs = AUTH_CODE_TTL_MS }: CreatePendingRegistrationProps) {
    return new PendingRegistration({
      id,
      username,
      email: email.toLowerCase(),
      passwordHash,
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      createdAt: now.toISOString(),
    });
  }

  static restore(snapshot: PendingRegistrationSnapshot): PendingRegistration {
    return new PendingRegistration({ ...snapshot });
  }

  isExpired(now: Date): boolean {
    return now.getTime() >= Date.parse(this.props.expiresAt);
  }

  /** El usuario que nace al aprobarse el registro */
  toUser(id: string, now: Date): User {
    return User.register({
      id,
      username: this.props.username,
      email: this.props.email,
      passwordHash: this.props.passwordHash,
      now,
    });
  }

  toSnapshot(): PendingRegistrationSnapshot {
    return { ...this.props };
  }
}
