import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Cómo un motor abre, firma y deshace una transacción. `H` es lo que el motor
 * necesita para seguir hablando dentro de ella (en SQLite nada, porque la
 * conexión es una; en la Data API de Aurora, el `transactionId`).
 */
export interface TransactionDriver<H> {
  begin(): Promise<H>;
  commit(handle: H): Promise<void>;
  rollback(handle: H): Promise<void>;
}

export interface TransactionScopeOptions {
  /**
   * `true` cuando todas las transacciones comparten una sola conexión: se
   * ejecutan de una en una, y lo que se pide desde fuera espera a que termine
   * la abierta. Con `false` (cada transacción tiene su propia sesión en el
   * motor) las transacciones corren en paralelo y nada espera.
   */
  serialize: boolean;
}

/** La transacción de un contexto asíncrono. Se cierra al terminar para no filtrarse. */
interface Frame<H> {
  handle: H;
  open: boolean;
}

/**
 * Ata una transacción al contexto asíncrono (`AsyncLocalStorage`) de quien la
 * abre: todo lo que el trabajo espere, aunque se mezcle con otras peticiones,
 * sabe que pertenece a ella. Es independiente del motor: cada adaptador aporta
 * su `TransactionDriver`.
 *
 * - `run` abre la transacción, firma si el trabajo termina y la deshace si
 *   rechaza. Anidado, dentro del mismo contexto, solo ejecuta el trabajo: lo
 *   que lance sube hasta la transacción externa, que es la que se deshace.
 * - `statement` es para lo que se ejecuta sin transacción propia: con
 *   `serialize`, espera a que no haya una transacción ajena abierta (en SQLite
 *   vería sus escrituras sin firmar, o se deshará con ella) y la impide
 *   mientras corre.
 * - `handle` entrega al adaptador lo que el motor pide dentro de la transacción.
 */
export class TransactionScope<H> {
  private readonly context = new AsyncLocalStorage<Frame<H>>();
  /** Termina cuando suelta el turno quien lo tiene (solo con `serialize`): una transacción o un `statement` */
  private active: Promise<void> | undefined;

  constructor(
    private readonly driver: TransactionDriver<H>,
    private readonly options: TransactionScopeOptions,
  ) {}

  /** `true` si el código que llama corre dentro de una transacción abierta */
  inTransaction(): boolean {
    return this.context.getStore()?.open === true;
  }

  /** Lo que el motor necesita dentro de la transacción del contexto; `undefined` fuera de ella */
  handle(): H | undefined {
    const frame = this.context.getStore();
    return frame?.open ? frame.handle : undefined;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.inTransaction()) return work();

    const release = await this.acquire();
    try {
      return await this.execute(work);
    } finally {
      release();
    }
  }

  /**
   * Ejecuta `statement` fuera de una transacción propia. Con `serialize`, y
   * desde fuera de la transacción abierta, toma el turno mientras dura: ninguna
   * transacción empieza entre sus pasos aunque `statement` cruce `await` (un
   * repositorio que lee y luego escribe). Si no hay nadie con el turno, lo toma
   * en el acto. Dentro de la transacción del contexto, o sin `serialize`, corre
   * directo.
   */
  async statement<T>(statement: () => T | Promise<T>): Promise<T> {
    if (!this.isSerialized()) return statement();

    const release = await this.acquire();
    try {
      return await statement();
    } finally {
      release();
    }
  }

  /** `true` si lo que llama debe esperar su turno: serializa y no corre dentro de la transacción */
  private isSerialized(): boolean {
    return this.options.serialize && !this.inTransaction();
  }

  /** Reserva el turno; la devolución lo libera y despierta a quienes esperan */
  private async acquire(): Promise<() => void> {
    if (!this.options.serialize) return () => {};

    while (this.active !== undefined) await this.active;
    // Sin `await` desde la comprobación: el turno se toma en el mismo instante
    let finish!: () => void;
    const turn = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.active = turn;

    return () => {
      this.active = undefined;
      finish();
    };
  }

  private async execute<T>(work: () => Promise<T>): Promise<T> {
    const frame: Frame<H> = { handle: await this.driver.begin(), open: true };
    try {
      const result = await this.context.run(frame, work);
      frame.open = false;
      await this.driver.commit(frame.handle);
      return result;
    } catch (error) {
      frame.open = false;
      // Si el motor ya la deshizo (p. ej. falló el COMMIT), el error útil es el original
      await this.driver.rollback(frame.handle).catch(() => undefined);
      throw error;
    }
  }
}
