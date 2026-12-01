import type { AuthCode, AuthCodePurpose } from '@/domain/auth/auth-code';
import type { AuthDeps } from './auth-deps';
import { invalidCode } from './errors';

/**
 * Comprueba un código sin consumirlo. Un fallo se guarda **antes** de lanzar y
 * fuera de cualquier transacción: si no, el rollback borraría el intento.
 */
export class CodeVerifier {
  constructor(private readonly deps: Pick<AuthDeps, 'codes' | 'digest' | 'clock'>) {}

  check(email: string, purpose: AuthCodePurpose, code: string): AuthCode {
    const record = this.deps.codes.findLatestUnused(email, purpose);
    if (!record?.isUsable(this.deps.clock.now())) throw invalidCode();

    if (!this.deps.digest.matches(code, record.codeHash)) {
      this.deps.codes.save(record.withFailedAttempt());
      throw invalidCode();
    }
    return record;
  }
}
