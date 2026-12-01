/** Estado completo de un usuario, tal como se guarda */
export interface UserSnapshot {
  id: string;
  username: string;
  /** En minúsculas */
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

/** Lo que sale de la API: nunca el hash */
export type PublicUser = Omit<UserSnapshot, 'passwordHash'>;

export interface RegisterUserProps {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  now: Date;
}

/**
 * Usuario del panel. Los datos llegan ya validados (registro aprobado), así
 * que la entidad solo guarda y cambia su estado.
 */
export class User {
  private constructor(private readonly props: Readonly<UserSnapshot>) {}

  static register({ id, username, email, passwordHash, now }: RegisterUserProps): User {
    const at = now.toISOString();
    return new User({ id, username, email: email.toLowerCase(), passwordHash, createdAt: at, updatedAt: at });
  }

  static restore(snapshot: UserSnapshot): User {
    return new User({ ...snapshot });
  }

  withPasswordHash(passwordHash: string, now: Date): User {
    return new User({ ...this.props, passwordHash, updatedAt: now.toISOString() });
  }

  get id(): string {
    return this.props.id;
  }

  get email(): string {
    return this.props.email;
  }

  get username(): string {
    return this.props.username;
  }

  get passwordHash(): string {
    return this.props.passwordHash;
  }

  toSnapshot(): UserSnapshot {
    return { ...this.props };
  }

  toPublic(): PublicUser {
    const { passwordHash: _hidden, ...visible } = this.props;
    return visible;
  }
}
