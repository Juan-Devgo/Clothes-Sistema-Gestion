import { LedgerSync } from '@/application/ledger/ledger-sync';
import { SALE_STATES } from '@/domain/catalog/states';
import {
  deriveAccountStateFromLedger,
  getDetailSubtotal,
  getEffectiveSaleStateName,
  type AccountLedger,
  type LedgerSale,
} from '@/domain/ledger/ledger';
import type { LedgerRepository } from '@/domain/ledger/ledger-repository';
import { formatMoney, type CurrencyCode } from '@/domain/shared/money';
import { currencyOf, legacyBooks, toMinor, type LegacyBook } from './legacy-book';
import { buildImportPlan, IMPORT_TABLES } from './plan';
import type { StrapiData, StrapiRecord } from './strapi-source';
import { countRows, readCatalog, type ImportTarget } from './target';

/**
 * Conciliación: lo que quedó en la base nueva contra lo que había en Strapi.
 *
 *   1. Filas por tabla contra las que el plan esperaba.
 *   2. Suma de montos por moneda (precios, abonos, ajustes).
 *   3. Por cada cuenta, el libro armado directo desde Strapi (con las reglas de
 *      la app anterior) contra el que lee la API nueva: cargado, saldado,
 *      pendiente, abonado, disponible, deuda y saldo a favor; el estado de la
 *      cuenta, el de cada venta y las unidades pagadas de cada detalle.
 *
 * Devuelve una línea por diferencia; ninguna quiere decir que todo cuadra.
 */

const LEDGER_FIGURES = [
  ['totalCharged', 'cargado'],
  ['totalSettled', 'saldado'],
  ['totalPending', 'pendiente'],
  ['totalPaid', 'abonado'],
  ['available', 'disponible'],
  ['balance', 'deuda'],
  ['overpaid', 'saldo a favor'],
] as const satisfies readonly (readonly [keyof AccountLedger, string])[];

/** Ids que siempre cambian: la conciliación solo cuenta filas */
const countingIds = () => {
  let next = 0;
  return { next: () => `id-${++next}` };
};

async function countDifferences(data: StrapiData, target: ImportTarget): Promise<string[]> {
  const plan = buildImportPlan(data, countingIds(), await readCatalog(target));
  const differences: string[] = [];
  for (const table of IMPORT_TABLES) {
    const expected = plan.rows[table].length;
    const actual = await countRows(target, table);
    if (expected !== actual) differences.push(`${table}: se esperaban ${expected} filas y hay ${actual}.`);
  }
  return differences;
}

/** Suma por moneda en Strapi (solo lo que se migró) y en la base nueva */
async function sumDifferences<R extends StrapiRecord & { currency: string | null }>(
  label: string,
  records: readonly R[],
  amount: (record: R) => number | null,
  target: ImportTarget,
  sql: string,
): Promise<string[]> {
  const imported = new Set(
    (
      await target.all<{ doc: string }>(
        `SELECT legacy_document_id AS doc FROM (${sql}) AS t WHERE legacy_document_id IS NOT NULL`,
      )
    ).map((row) => row.doc),
  );
  const expected = new Map<CurrencyCode, number>();
  for (const record of records) {
    if (!imported.has(record.documentId)) continue;
    const currency = currencyOf(record.currency);
    expected.set(currency, (expected.get(currency) ?? 0) + toMinor(amount(record) ?? 0).minor);
  }
  // En Postgres `sum` de BIGINT es NUMERIC: se vuelve a BIGINT para que llegue como número
  const actual = new Map(
    (
      await target.all<{ currency: CurrencyCode; total: number }>(
        `SELECT currency, CAST(sum(amount) AS BIGINT) AS total FROM (${sql}) AS t GROUP BY currency`,
      )
    ).map((row) => [row.currency, row.total]),
  );
  const currencies = new Set([...expected.keys(), ...actual.keys()]);
  return [...currencies].flatMap((currency) => {
    const want = expected.get(currency) ?? 0;
    const have = actual.get(currency) ?? 0;
    return want === have
      ? []
      : [`${label} (${currency}): Strapi suma ${formatMoney(currency, want)} y la base nueva ${formatMoney(currency, have)}.`];
  });
}

async function moneyDifferences(data: StrapiData, target: ImportTarget): Promise<string[]> {
  return [
    ...(await sumDifferences(
      'Precios de productos',
      data.products,
      (product) => Math.max(0, product.price ?? 0),
      target,
      'SELECT legacy_document_id, currency, price_minor AS amount FROM products',
    )),
    ...(await sumDifferences(
      'Abonos',
      data.payments,
      (payment) => payment.amount,
      target,
      'SELECT legacy_document_id, currency, amount_minor AS amount FROM account_payments',
    )),
    ...(await sumDifferences(
      'Ajustes de ventas',
      data.sales,
      (sale) => sale.adjustment,
      target,
      'SELECT legacy_document_id, currency, adjustment_minor AS amount FROM sales',
    )),
  ];
}

async function bookDifferences(book: LegacyBook, target: ImportTarget, ledgers: LedgerRepository): Promise<string[]> {
  const who = `Cuenta de ${book.customerName}`;
  const [row] = await target.all<{ id: string }>('SELECT id FROM accounts WHERE legacy_document_id = :doc', {
    doc: book.account.documentId,
  });
  const account = row && (await ledgers.account(row.id));
  if (!account) return [`${who}: no está en la base nueva.`];

  const input = await ledgers.book(account);
  const ledger = await new LedgerSync(ledgers).read(account);
  const legacy = book.ledger;
  const differences: string[] = [];

  for (const [figure, label] of LEDGER_FIGURES) {
    if (legacy[figure] !== ledger[figure]) {
      differences.push(
        `${who}: ${label} ${formatMoney(legacy.currency, legacy[figure])} en Strapi y ${formatMoney(ledger.currency, ledger[figure])} en la base nueva.`,
      );
    }
  }

  // Los ids nuevos se traducen al documento de Strapi para comparar uno a uno
  const docOf = async (table: string, ids: string[]) => {
    const docs = new Map<string, string>();
    for (const id of ids) {
      const [found] = await target.all<{ doc: string | null }>(
        `SELECT legacy_document_id AS doc FROM ${table} WHERE id = :id`,
        { id },
      );
      docs.set(id, found?.doc ?? id);
    }
    return docs;
  };
  const saleDocs = await docOf('sales', input.sales.map((sale) => sale.id));

  const expectedAccountState = deriveAccountStateFromLedger(
    legacy,
    input.sales.map((sale) => ({ ...sale, id: saleDocs.get(sale.id)! })),
  );
  if (account.state !== expectedAccountState) {
    differences.push(`${who}: estado ${expectedAccountState} en Strapi y ${account.state} en la base nueva.`);
  }

  for (const sale of input.sales) {
    const doc = saleDocs.get(sale.id)!;
    const expected = getEffectiveSaleStateName(legacy, { ...sale, id: doc });
    if (sale.state !== expected) {
      differences.push(`${who}: la venta del ${sale.createdAt.slice(0, 10)} queda ${sale.state} y en Strapi ${expected}.`);
    }
  }

  const detailDocs = await docOf('product_details', input.details.map((detail) => detail.id));
  for (const detail of input.details) {
    const entry = legacy.byDetail[detailDocs.get(detail.id)!];
    const paid = ledger.byDetail[detail.id]?.paidUnits;
    if (!entry) differences.push(`${who}: un detalle de la base nueva no está en el libro de Strapi.`);
    else if (entry.paidUnits !== paid) {
      differences.push(`${who}: un detalle tiene ${paid} unidades pagadas y en Strapi ${entry.paidUnits}.`);
    }
  }
  if (input.details.length !== legacy.entries.length) {
    differences.push(`${who}: ${legacy.entries.length} detalles en Strapi y ${input.details.length} en la base nueva.`);
  }
  return differences;
}

export async function reconcile(data: StrapiData, target: ImportTarget): Promise<string[]> {
  const books: string[] = [];
  for (const book of legacyBooks(data)) books.push(...(await bookDifferences(book, target, target.ledgers)));
  return [...(await countDifferences(data, target)), ...(await moneyDifferences(data, target)), ...books];
}

/**
 * Lo que Strapi tenía guardado y el libro corrige: la deuda y el estado de
 * cada cuenta, el estado y el total de cada venta (la app anterior lo
 * recalculaba con el precio actual del producto, así que el guardado podía
 * quedar viejo) y las unidades pagadas que habría ajustado en su próxima
 * sincronización. No son diferencias de la migración: el sistema nuevo los
 * recalcula.
 */
export function storedValueWarnings(data: StrapiData): string[] {
  return legacyBooks(data).flatMap((book) => {
    const who = `Cuenta de ${book.customerName}`;
    const warnings: string[] = [];
    const { ledger, account } = book;
    const stored = toMinor(account.amount ?? 0).minor;
    if (stored !== ledger.balance) {
      warnings.push(
        `${who}: Strapi guardaba ${formatMoney(ledger.currency, stored)} de deuda y el libro da ${formatMoney(ledger.currency, ledger.balance)}.`,
      );
    }
    const sales = data.sales.filter((sale) => sale.customerId === account.customerId);
    const ledgerSales: LedgerSale[] = sales.map((sale) => ({
      id: sale.documentId,
      state: SALE_STATES.is(sale.state) ? sale.state : 'PAID',
      adjustment: 0,
      currency: currencyOf(sale.currency),
      createdAt: sale.createdAt,
    }));
    const state = deriveAccountStateFromLedger(ledger, ledgerSales);
    if (account.state !== state) {
      warnings.push(`${who}: Strapi guardaba el estado ${account.state ?? 'vacío'} y el libro da ${state}.`);
    }
    for (const sale of ledgerSales) {
      const effective = getEffectiveSaleStateName(ledger, sale);
      if (effective !== sale.state) {
        warnings.push(`${who}: la venta del ${sale.createdAt.slice(0, 10)} estaba ${sale.state} y el libro da ${effective}.`);
      }
    }
    for (const sale of sales) {
      const total =
        toMinor(sale.adjustment ?? 0).minor +
        ledger.entries
          .filter((entry) => entry.saleId === sale.documentId)
          .reduce((sum, entry) => sum + getDetailSubtotal(entry.detail), 0);
      const stored = toMinor(sale.amount ?? 0).minor;
      if (stored !== total) {
        warnings.push(
          `Venta del ${sale.createdAt.slice(0, 10)} de ${book.customerName}: Strapi guardaba un total de ${formatMoney(ledger.currency, stored)} y la app lo calculaba en ${formatMoney(ledger.currency, total)}.`,
        );
      }
    }
    if (book.changes.length > 0) {
      warnings.push(`${who}: al sincronizar el libro cambian las unidades pagadas de ${book.changes.length} productos.`);
    }
    return warnings;
  });
}
