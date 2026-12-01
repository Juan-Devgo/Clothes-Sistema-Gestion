import type { PasswordHasher, SecretDigest, SecretGenerator } from '@/domain/auth/auth-ports';
import type {
  AuthCodeRepository,
  PendingRegistrationRepository,
  SessionRepository,
  UserRepository,
} from '@/domain/auth/auth-repositories';
import type { PublicUser } from '@/domain/auth/user';
import type { Clock, IdGenerator, Mailer, RateLimiter, TransactionRunner } from '@/domain/shared/ports';

export interface AuthConfig {
  /** Destino de los códigos que aprueban un registro */
  adminEmail: string;
  sessionTtlMs: number;
}

/** Todo lo que necesitan los casos de uso de autenticación */
export interface AuthDeps {
  users: UserRepository;
  sessions: SessionRepository;
  codes: AuthCodeRepository;
  pending: PendingRegistrationRepository;
  hasher: PasswordHasher;
  secrets: SecretGenerator;
  digest: SecretDigest;
  mailer: Mailer;
  limiter: RateLimiter;
  tx: TransactionRunner;
  ids: IdGenerator;
  clock: Clock;
  config: AuthConfig;
}

/** Quién hace la petición: lo resuelve la sesión */
export interface AuthContext {
  user: PublicUser;
  sessionId: string;
}
