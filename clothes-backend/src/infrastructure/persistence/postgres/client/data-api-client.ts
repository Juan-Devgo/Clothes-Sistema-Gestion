import {
  BeginTransactionCommand,
  CommitTransactionCommand,
  ExecuteStatementCommand,
  RDSDataClient,
  RollbackTransactionCommand,
  type ColumnMetadata,
  type Field,
  type SqlParameter,
} from '@aws-sdk/client-rds-data';
import { compileNamedParams, valuesFor } from './named-params';
import type { QueryResult, SqlClient, SqlParams, SqlRow, SqlValue } from './sql-client';
import { toSafeNumber } from './values';

export interface DataApiClientOptions {
  /** ARN del clúster Aurora con la Data API habilitada */
  resourceArn: string;
  /** ARN del secreto de Secrets Manager con el usuario de la base */
  secretArn: string;
  database: string;
  /** Cliente del SDK; por defecto uno con la región y credenciales del entorno (en Lambda, las del rol) */
  client?: RDSDataClient;
  /**
   * Reintentos mientras un clúster en pausa (0 ACU) se reanuda. Por defecto 12 × 2 s ≈ 24 s:
   * AWS documenta ~15 s para reanudar, y cabe en los 30 s de la Lambda y de CloudFront.
   */
  resumeAttempts?: number;
  resumeDelayMs?: number;
}

/** Tipos que llegan como texto (`longReturnType`/`decimalReturnType` = STRING) y son números en JS */
const NUMERIC_TYPES = new Set([
  'int2',
  'int4',
  'int8',
  'smallint',
  'integer',
  'bigint',
  'serial',
  'bigserial',
  'oid',
  'numeric',
  'decimal',
]);

/** Campos de `Field`: el SDK lo tipa como una unión con un solo miembro presente */
interface FieldShape {
  isNull?: boolean;
  booleanValue?: boolean;
  longValue?: number;
  doubleValue?: number;
  stringValue?: string;
  blobValue?: Uint8Array;
  arrayValue?: unknown;
}

/** Un parámetro con nombre como lo pide la Data API */
export function toSqlParameter(name: string, value: SqlValue): SqlParameter {
  if (value === null) return { name, value: { isNull: true } };
  if (typeof value === 'boolean') return { name, value: { booleanValue: value } };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { name, value: { longValue: value } } : { name, value: { doubleValue: value } };
  }
  return { name, value: { stringValue: value } };
}

/** Un campo del resultado con el mismo tipo de JS que da `BunSqlClient` */
export function fromField(field: Field, typeName = ''): SqlValue {
  const shape = field as FieldShape;
  if (shape.isNull) return null;
  if (shape.booleanValue !== undefined) return shape.booleanValue;
  if (shape.longValue !== undefined) return toSafeNumber(shape.longValue);
  if (shape.doubleValue !== undefined) return shape.doubleValue;
  if (shape.stringValue !== undefined) {
    return NUMERIC_TYPES.has(typeName.toLowerCase()) ? toSafeNumber(shape.stringValue) : shape.stringValue;
  }
  throw new TypeError(`Tipo de columna no soportado por la persistencia: ${typeName || 'desconocido'}`);
}

/** Filas de la Data API (`records` + `columnMetadata`) como objetos por nombre de columna */
export function toRows(records: Field[][] = [], columns: ColumnMetadata[] = []): SqlRow[] {
  return records.map((record) => {
    const row: SqlRow = {};
    record.forEach((field, index) => {
      const column = columns[index];
      row[column?.label || column?.name || String(index)] = fromField(field, column?.typeName);
    });
    return row;
  });
}

/** Un nombre de excepción del SDK: así se reconocen sin depender de la clase exacta */
function errorName(error: unknown): string | undefined {
  return error instanceof Error ? error.name : undefined;
}

/**
 * Postgres de Aurora por la RDS Data API (HTTPS, sin VPC). Una sentencia por
 * llamada; las transacciones son un `transactionId` que la Data API mantiene.
 *
 * Los enteros grandes y los decimales se piden como texto y se convierten con
 * `toSafeNumber`, así nunca se pierde precisión en silencio. Las fechas del
 * esquema son texto ISO y las listas viajan como JSON: no hace falta `typeHint`.
 * Límites a tener en cuenta: una sentencia por `ExecuteStatement` y ~1 MB de
 * resultado (las consultas paginan o agregan en SQL).
 */
export class DataApiClient implements SqlClient {
  private readonly client: RDSDataClient;
  private readonly target: { resourceArn: string; secretArn: string };
  private readonly resumeAttempts: number;
  private readonly resumeDelayMs: number;

  constructor(private readonly options: DataApiClientOptions) {
    this.client = options.client ?? new RDSDataClient({});
    this.target = { resourceArn: options.resourceArn, secretArn: options.secretArn };
    this.resumeAttempts = options.resumeAttempts ?? 12;
    this.resumeDelayMs = options.resumeDelayMs ?? 2_000;
  }

  async query<R = SqlRow>(sql: string, params: SqlParams = {}, transactionId?: string): Promise<QueryResult<R>> {
    // Solo los parámetros que la sentencia usa; uno que falta es un error
    const { names } = compileNamedParams(sql);
    const values = valuesFor(names, params);
    const parameters = names.map((name, index) => toSqlParameter(name, values[index] ?? null));

    const output = await this.send(() =>
      this.client.send(
        new ExecuteStatementCommand({
          ...this.target,
          database: this.options.database,
          sql,
          parameters,
          transactionId,
          includeResultMetadata: true,
          resultSetOptions: { longReturnType: 'STRING', decimalReturnType: 'STRING' },
        }),
      ),
    );
    const rows = toRows(output.records, output.columnMetadata) as R[];
    // Un SELECT informa 0 escritas: entonces cuentan las filas leídas
    return { rows, affected: output.numberOfRecordsUpdated || rows.length };
  }

  async begin(): Promise<string> {
    const output = await this.send(() =>
      this.client.send(new BeginTransactionCommand({ ...this.target, database: this.options.database })),
    );
    if (!output.transactionId) throw new Error('La Data API no devolvió el id de la transacción');
    return output.transactionId;
  }

  async commit(transactionId: string): Promise<void> {
    await this.client.send(new CommitTransactionCommand({ ...this.target, transactionId }));
  }

  async rollback(transactionId: string): Promise<void> {
    await this.client.send(new RollbackTransactionCommand({ ...this.target, transactionId }));
  }

  async close(): Promise<void> {
    this.client.destroy();
  }

  /** Reintenta mientras el clúster se reanuda; cualquier otro error sube igual */
  private async send<T>(call: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call();
      } catch (error) {
        if (errorName(error) !== 'DatabaseResumingException' || attempt >= this.resumeAttempts) throw error;
        await Bun.sleep(this.resumeDelayMs);
      }
    }
  }
}
