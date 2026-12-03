import type { AuthCode, AuthCodePurpose } from '@/domain/auth/auth-code';
import type { AuthDeps } from './auth-deps';
import { invalidCode } from './errors';

/**
 * Comprueba un código sin consumirlo. Un fallo se guarda **antes** de lanzar y
 * fuera de cualquier transacción: si no, el rollback borraría el intento.
 */
export class CodeVerifier {
  constructor(private readonly deps: Pick<AuthDeps, 'codes' | 'digest' | 'clock'>) {}

  async check(email: string, purpose: AuthCodePurpose, code: string): Promise<AuthCode> {
    const record = await this.deps.codes.findLatestUnused(email, purpose);
    if (!record?.isUsable(this.deps.clock.now())) throw invalidCode();

    if (!this.deps.digest.matches(code, record.codeHash)) {
      await this.deps.codes.save(record.withFailedAttempt());
      throw invalidCode();
    }
    return record;
  }

  /**
   * Gasta el código dentro de la transacción que lo consume. Entre `check` y
   * la transacción hubo `await`, así que otra petición pudo gastarlo antes: el
   * repositorio lo marca solo si sigue sin usar, en un paso atómico (dos
   * peticiones con el mismo código no pasan ambas, ni en Postgres).
   */
  async spend(record: AuthCode, now: Date): Promise<void> {
    if (!(await this.deps.codes.spend(record, now))) throw invalidCode();
  }
}
