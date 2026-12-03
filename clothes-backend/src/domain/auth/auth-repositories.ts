import type { AuthCode, AuthCodePurpose } from './auth-code';
import type { PendingRegistration } from './pending-registration';
import type { Session } from './session';
import type { User } from './user';

export interface UserRepository {
  /**
   * Inserta o actualiza.
   * @throws DuplicateKeyError si el correo o el nombre ya los usa otro usuario.
   */
  save(user: User): Promise<void>;
  findById(id: string): Promise<User | null>;
  /** Sin importar mayúsculas */
  findByEmail(email: string): Promise<User | null>;
  existsByUsername(username: string): Promise<boolean>;
}

export interface SessionRepository {
  save(session: Session): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  /** Cierra las sesiones del usuario salvo `exceptSessionId`. Devuelve cuántas cerró. */
  deleteByUser(userId: string, exceptSessionId?: string): Promise<number>;
}

export interface AuthCodeRepository {
  /** Inserta o actualiza (intentos, uso) */
  save(code: AuthCode): Promise<void>;
  /** El más reciente sin usar para ese correo y propósito, vigente o no */
  findLatestUnused(email: string, purpose: AuthCodePurpose): Promise<AuthCode | null>;
  /** Marca como usados los que sigan sin usar: al pedir uno nuevo, el anterior muere */
  revokeUnused(email: string, purpose: AuthCodePurpose, now: Date): Promise<void>;
  /**
   * Gasta el código: lo marca como usado solo si sigue sin usar, en un único
   * paso atómico del motor. `false` si otra petición lo gastó o lo revocó antes.
   */
  spend(code: AuthCode, now: Date): Promise<boolean>;
}

export interface PendingRegistrationRepository {
  /** Una por correo: una solicitud nueva reemplaza la anterior */
  save(pending: PendingRegistration): Promise<void>;
  findByEmail(email: string): Promise<PendingRegistration | null>;
  deleteByEmail(email: string): Promise<void>;
}
