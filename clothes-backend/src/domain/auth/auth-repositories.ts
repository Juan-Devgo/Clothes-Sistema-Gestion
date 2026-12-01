import type { AuthCode, AuthCodePurpose } from './auth-code';
import type { PendingRegistration } from './pending-registration';
import type { Session } from './session';
import type { User } from './user';

export interface UserRepository {
  /**
   * Inserta o actualiza.
   * @throws DuplicateKeyError si el correo o el nombre ya los usa otro usuario.
   */
  save(user: User): void;
  findById(id: string): User | null;
  /** Sin importar mayúsculas */
  findByEmail(email: string): User | null;
  existsByUsername(username: string): boolean;
}

export interface SessionRepository {
  save(session: Session): void;
  findByTokenHash(tokenHash: string): Session | null;
  deleteByTokenHash(tokenHash: string): void;
  /** Cierra las sesiones del usuario salvo `exceptSessionId`. Devuelve cuántas cerró. */
  deleteByUser(userId: string, exceptSessionId?: string): number;
}

export interface AuthCodeRepository {
  /** Inserta o actualiza (intentos, uso) */
  save(code: AuthCode): void;
  /** El más reciente sin usar para ese correo y propósito, vigente o no */
  findLatestUnused(email: string, purpose: AuthCodePurpose): AuthCode | null;
  /** Marca como usados los que sigan sin usar: al pedir uno nuevo, el anterior muere */
  revokeUnused(email: string, purpose: AuthCodePurpose, now: Date): void;
}

export interface PendingRegistrationRepository {
  /** Una por correo: una solicitud nueva reemplaza la anterior */
  save(pending: PendingRegistration): void;
  findByEmail(email: string): PendingRegistration | null;
  deleteByEmail(email: string): void;
}
