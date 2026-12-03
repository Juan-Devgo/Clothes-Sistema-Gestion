import { describe, expect, mock, test } from 'bun:test';
import {
  BeginTransactionCommand,
  CommitTransactionCommand,
  ExecuteStatementCommand,
  RDSDataClient,
  RollbackTransactionCommand,
} from '@aws-sdk/client-rds-data';
import { DataApiClient, fromField, toRows, toSqlParameter } from '@/infrastructure/persistence/postgres/client/data-api-client';

const TARGET = {
  resourceArn: 'arn:aws:rds:us-east-1:000000000000:cluster:prueba',
  secretArn: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:prueba',
  database: 'clothes',
};

/** Un cliente del SDK que no sale a la red: `send` responde lo que diga el test */
function fakeSdk(respond: (command: unknown) => unknown) {
  const sdk = new RDSDataClient({ region: 'us-east-1', credentials: { accessKeyId: 'prueba', secretAccessKey: 'prueba' } });
  const send = mock(async (command: unknown) => respond(command));
  sdk.send = send as never;
  return { sdk, send };
}

/** El `input` del comando número `index` enviado */
const inputOf = (send: ReturnType<typeof fakeSdk>['send'], index = 0) =>
  (send.mock.calls[index]?.[0] as { input: Record<string, unknown> }).input;

describe('valores de la Data API', () => {
  test('parámetros: cada tipo de JS en su campo', () => {
    expect(toSqlParameter('a', null)).toEqual({ name: 'a', value: { isNull: true } });
    expect(toSqlParameter('a', true)).toEqual({ name: 'a', value: { booleanValue: true } });
    expect(toSqlParameter('a', 5_000_000)).toEqual({ name: 'a', value: { longValue: 5_000_000 } });
    expect(toSqlParameter('a', 2.5)).toEqual({ name: 'a', value: { doubleValue: 2.5 } });
    expect(toSqlParameter('a', 'texto')).toEqual({ name: 'a', value: { stringValue: 'texto' } });
  });

  test('campos: los enteros y decimales en texto vuelven a número, el texto queda texto', () => {
    expect(fromField({ isNull: true }, 'text')).toBeNull();
    expect(fromField({ booleanValue: false }, 'bool')).toBe(false);
    expect(fromField({ stringValue: '9007199254740991' }, 'int8')).toBe(Number.MAX_SAFE_INTEGER);
    expect(fromField({ stringValue: '12.50' }, 'numeric')).toBe(12.5);
    expect(fromField({ stringValue: '0042' }, 'text')).toBe('0042');
    expect(fromField({ doubleValue: 1.25 }, 'float8')).toBe(1.25);
    expect(fromField({ longValue: 7 }, 'int4')).toBe(7);
  });

  test('un entero que no cabe en number o un tipo desconocido son errores', () => {
    expect(() => fromField({ stringValue: '9007199254740993' }, 'int8')).toThrow(RangeError);
    expect(() => fromField({ arrayValue: { stringValues: ['a'] } }, '_text')).toThrow('Tipo de columna no soportado');
  });

  test('filas por la etiqueta de la columna', () => {
    const rows = toRows(
      [[{ stringValue: 'p-1' }, { stringValue: '3' }, { isNull: true }]],
      [
        { name: 'id', label: 'id', typeName: 'text' },
        { name: 'count', label: 'n', typeName: 'int8' },
        { name: 'label', typeName: 'text' },
      ],
    );
    expect(rows).toEqual([{ id: 'p-1', n: 3, label: null }]);
  });
});

describe('DataApiClient', () => {
  test('ExecuteStatement con el destino, solo los parámetros usados y números como texto', async () => {
    const { sdk, send } = fakeSdk(() => ({
      records: [[{ stringValue: 'a' }, { stringValue: '2' }]],
      columnMetadata: [
        { label: 'id', typeName: 'text' },
        { label: 'total', typeName: 'numeric' },
      ],
      numberOfRecordsUpdated: 0,
    }));
    const client = new DataApiClient({ ...TARGET, client: sdk });

    const result = await client.query('SELECT id, total FROM t WHERE id = :id', { id: 'a', extra: 1 }, 'tx-1');

    expect(result).toEqual({ rows: [{ id: 'a', total: 2 }], affected: 1 });
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ExecuteStatementCommand);
    expect(inputOf(send)).toEqual({
      ...TARGET,
      sql: 'SELECT id, total FROM t WHERE id = :id',
      parameters: [{ name: 'id', value: { stringValue: 'a' } }],
      transactionId: 'tx-1',
      includeResultMetadata: true,
      resultSetOptions: { longReturnType: 'STRING', decimalReturnType: 'STRING' },
    });
  });

  test('una escritura cuenta las filas escritas; un parámetro que falta no llega a enviarse', async () => {
    const { sdk, send } = fakeSdk(() => ({ numberOfRecordsUpdated: 3 }));
    const client = new DataApiClient({ ...TARGET, client: sdk });

    expect(await client.query('DELETE FROM t WHERE x = :x', { x: null })).toEqual({ rows: [], affected: 3 });
    await expect(client.query('DELETE FROM t WHERE x = :x')).rejects.toThrow('Falta el parámetro :x');
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('begin, commit y rollback con el id de la transacción', async () => {
    const { sdk, send } = fakeSdk((command) => (command instanceof BeginTransactionCommand ? { transactionId: 'tx-9' } : {}));
    const client = new DataApiClient({ ...TARGET, client: sdk });

    const id = await client.begin();
    await client.commit(id);
    await client.rollback(id);

    expect(id).toBe('tx-9');
    expect(inputOf(send, 0)).toEqual(TARGET);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(CommitTransactionCommand);
    expect(inputOf(send, 1)).toEqual({ resourceArn: TARGET.resourceArn, secretArn: TARGET.secretArn, transactionId: 'tx-9' });
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(RollbackTransactionCommand);
  });

  test('sin id de transacción en la respuesta es un error', async () => {
    const { sdk } = fakeSdk(() => ({}));
    await expect(new DataApiClient({ ...TARGET, client: sdk }).begin()).rejects.toThrow('no devolvió el id');
  });

  test('reintenta mientras el clúster se reanuda y se rinde tras los intentos', async () => {
    const resuming = () => Object.assign(new Error('reanudando'), { name: 'DatabaseResumingException' });
    let calls = 0;
    const { sdk, send } = fakeSdk(() => {
      calls += 1;
      if (calls < 3) throw resuming();
      return { numberOfRecordsUpdated: 1 };
    });
    const client = new DataApiClient({ ...TARGET, client: sdk, resumeAttempts: 3, resumeDelayMs: 0 });

    expect((await client.query('UPDATE t SET a = 1')).affected).toBe(1);
    expect(send).toHaveBeenCalledTimes(3);

    const { sdk: asleep } = fakeSdk(() => {
      throw resuming();
    });
    await expect(new DataApiClient({ ...TARGET, client: asleep, resumeAttempts: 2, resumeDelayMs: 0 }).begin()).rejects.toThrow(
      'reanudando',
    );
  });

  test('otro error no se reintenta', async () => {
    const { sdk, send } = fakeSdk(() => {
      throw Object.assign(new Error('mal SQL'), { name: 'BadRequestException' });
    });
    await expect(new DataApiClient({ ...TARGET, client: sdk, resumeDelayMs: 0 }).query('SELEC 1')).rejects.toThrow('mal SQL');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
