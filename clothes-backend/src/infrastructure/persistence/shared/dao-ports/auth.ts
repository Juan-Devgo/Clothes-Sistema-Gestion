import type { Awaitable } from '../statement-runner';

export interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

export const USER_COLUMNS = [
  'id',
  'username',
  'email',
  'password_hash',
  'created_at',
  'updated_at',
] as const satisfies readonly (keyof UserRow)[];

/** `users`. El correo se compara sin mayúsculas. */
export interface UserDaoPort {
  insert(row: UserRow): Awaitable<void>;
  update(row: UserRow): Awaitable<void>;
  exists(id: string): Awaitable<boolean>;
  findById(id: string): Awaitable<UserRow | null>;
  findByEmail(email: string): Awaitable<UserRow | null>;
  existsByUsername(username: string): Awaitable<boolean>;
}

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export const SESSION_COLUMNS = [
  'id',
  'user_id',
  'token_hash',
  'expires_at',
  'created_at',
] as const satisfies readonly (keyof SessionRow)[];

/** `sessions`. Las sesiones no cambian: se crean y se borran. */
export interface SessionDaoPort {
  insert(row: SessionRow): Awaitable<void>;
  findByTokenHash(tokenHash: string): Awaitable<SessionRow | null>;
  deleteByTokenHash(tokenHash: string): Awaitable<number>;
  deleteByUser(userId: string, exceptId: string | null): Awaitable<number>;
}

export interface AuthCodeRow {
  id: string;
  email: string;
  purpose: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export const AUTH_CODE_COLUMNS = [
  'id',
  'email',
  'purpose',
  'code_hash',
  'attempts',
  'expires_at',
  'used_at',
  'created_at',
] as const satisfies readonly (keyof AuthCodeRow)[];

/** `auth_codes`. El correo se compara sin mayúsculas. */
export interface AuthCodeDaoPort {
  insert(row: AuthCodeRow): Awaitable<void>;
  /** Lo único que cambia de un código: intentos y uso */
  update(row: AuthCodeRow): Awaitable<void>;
  exists(id: string): Awaitable<boolean>;
  findLatestUnused(email: string, purpose: string): Awaitable<AuthCodeRow | null>;
  markUnusedAsUsed(email: string, purpose: string, usedAt: string): Awaitable<void>;
  /** Marca como usado el código si seguía sin usar, en una sola sentencia. Devuelve cuántos marcó. */
  markUsed(id: string, usedAt: string): Awaitable<number>;
}

export interface PendingRegistrationRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  expires_at: string;
  created_at: string;
}

export const PENDING_REGISTRATION_COLUMNS = [
  'id',
  'username',
  'email',
  'password_hash',
  'expires_at',
  'created_at',
] as const satisfies readonly (keyof PendingRegistrationRow)[];

/** `pending_registrations`: una fila por correo (sin mayúsculas) */
export interface PendingRegistrationDaoPort {
  /** Si ya había una con ese correo, la reemplaza */
  upsertByEmail(row: PendingRegistrationRow): Awaitable<void>;
  findByEmail(email: string): Awaitable<PendingRegistrationRow | null>;
  deleteByEmail(email: string): Awaitable<number>;
}
