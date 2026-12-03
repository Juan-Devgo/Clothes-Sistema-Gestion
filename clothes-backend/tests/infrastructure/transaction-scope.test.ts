import { describe, expect, test } from 'bun:test';
import { TransactionScope, type TransactionDriver } from '@/infrastructure/persistence/transaction-scope';

/** Motor de mentira: cada transacción recibe un asa propia, como el `transactionId` de la Data API */
class FakeDriver implements TransactionDriver<string> {
  readonly calls: string[] = [];
  private opened = 0;
  failCommit = false;

  async begin(): Promise<string> {
    const handle = `tx-${++this.opened}`;
    this.calls.push(`begin ${handle}`);
    return handle;
  }

  async commit(handle: string): Promise<void> {
    if (this.failCommit) throw new Error('commit falló');
    this.calls.push(`commit ${handle}`);
  }

  async rollback(handle: string): Promise<void> {
    this.calls.push(`rollback ${handle}`);
  }
}

const settle = () => Bun.sleep(10);

describe('TransactionScope', () => {
  test('cada contexto ve su propia asa y fuera de una transacción no hay ninguna', async () => {
    const scope = new TransactionScope(new FakeDriver(), { serialize: false });
    const seen: (string | undefined)[] = [];

    expect(scope.inTransaction()).toBe(false);
    expect(scope.handle()).toBeUndefined();

    await Promise.all([
      scope.run(async () => {
        await settle();
        seen.push(scope.handle());
      }),
      scope.run(async () => {
        seen.push(scope.handle());
        await settle();
        seen.push(scope.handle());
      }),
    ]);

    expect(seen.sort()).toEqual(['tx-1', 'tx-2', 'tx-2']);
    expect(scope.handle()).toBeUndefined();
  });

  test('sin serializar, las transacciones corren a la vez y nada espera', async () => {
    const driver = new FakeDriver();
    const scope = new TransactionScope(driver, { serialize: false });
    const log: string[] = [];

    const slow = scope.run(async () => {
      log.push('lenta:inicio');
      await settle();
      log.push('lenta:fin');
    });
    await scope.run(async () => {
      log.push('rápida');
    });
    // Una consulta suelta tampoco espera
    await scope.statement(() => log.push('suelta'));
    await slow;

    expect(log).toEqual(['lenta:inicio', 'rápida', 'suelta', 'lenta:fin']);
  });

  test('serializando, una consulta suelta espera a la transacción abierta', async () => {
    const scope = new TransactionScope(new FakeDriver(), { serialize: true });
    const log: string[] = [];

    const open = scope.run(async () => {
      log.push('tx:inicio');
      await settle();
      // Dentro de su contexto la consulta pasa directo
      await scope.statement(() => log.push('tx:consulta'));
      log.push('tx:fin');
    });
    await Promise.resolve();
    await scope.statement(() => log.push('suelta'));
    await open;

    expect(log).toEqual(['tx:inicio', 'tx:consulta', 'tx:fin', 'suelta']);
  });

  test('si el commit falla, deshace y deja el error original', async () => {
    const driver = new FakeDriver();
    driver.failCommit = true;
    const scope = new TransactionScope(driver, { serialize: true });

    await expect(scope.run(async () => 'ok')).rejects.toThrow('commit falló');
    expect(driver.calls).toEqual(['begin tx-1', 'rollback tx-1']);

    // El turno se liberó: la siguiente transacción corre
    driver.failCommit = false;
    await expect(scope.run(async () => 'otra')).resolves.toBe('otra');
  });

  test('un run anidado reutiliza la transacción: una sola apertura y una sola firma', async () => {
    const driver = new FakeDriver();
    const scope = new TransactionScope(driver, { serialize: true });

    await scope.run(() => scope.run(async () => scope.handle()));

    expect(driver.calls).toEqual(['begin tx-1', 'commit tx-1']);
  });
});
