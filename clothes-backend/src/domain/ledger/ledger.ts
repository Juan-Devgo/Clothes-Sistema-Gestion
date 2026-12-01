/**
 * Libro de cuenta: cuánto debe un cliente y qué parte ya abonó
 *
 * Portado de `clothes/lib/account-balance.ts`. La lógica es la misma; cambian
 * las entradas: el precio unitario ya viene fijado en el detalle (no se
 * recalcula con promociones) y los montos son enteros en unidades mínimas.
 *
 * Cada abono apunta a la compra que paga (`payment.saleId`). Sin esa relación
 * la plata sería fungible: un abono viejo de una compra ya saldada podía
 * terminar pagando la deuda de hoy, y al borrarlo se reabría la compra
 * equivocada. Con ella la cuenta se divide en **bolsillos** (`LedgerBucket`),
 * uno por compra fiada más uno para los productos cargados directo a la cuenta
 * (`LOOSE_BUCKET_ID`). Un bolsillo solo se paga con sus propios abonos.
 *
 * Dentro del bolsillo el reparto es **explícito**: cada detalle guarda en
 * `paidQuantity` cuántas de sus unidades ya se saldaron, y el usuario decide
 * cuáles marcar.
 *
 * Elegir a mano solo hace falta cuando el abono no alcanza para todo: si
 * cubre la compra completa se salda sola, y si un pago desaparece se sueltan
 * las unidades de *esa* compra que quedaron sin respaldo (ver
 * `planPaidUnitsSync`).
 *
 * De ahí salen tres cifras, por bolsillo y sumadas para la cuenta:
 *   - `pending`   → precio de las unidades fiadas que siguen sin saldar,
 *   - `settled`   → precio de las unidades ya marcadas como pagadas,
 *   - `available` → plata abonada a ese bolsillo que todavía no se asignó.
 *
 * El ajuste manual de la compra (`sale.adjustment`) entra al bolsillo como una
 * línea propia: un descuento rebaja lo pendiente y un incremento se cobra de
 * último, cuando la plata abonada ya cubrió la mercancía (ver
 * `resolveBucketBalance`).
 *
 * La deuda de la cuenta es **neta**: `Σ (pending − available)` por bolsillo.
 * Así un cliente que abona todo queda en cero (y su cuenta pasa a FREE) aunque
 * nadie haya marcado los productos todavía; los toggles deciden *qué* se puede
 * retirar, no cuánto debe. La suma es por bolsillo a propósito: un excedente
 * en una compra saldada no tapa la deuda de otra.
 *
 * El estado *registrado* de un detalle nunca se toca al cobrar: es la memoria
 * de qué se llevó fiado y por cuánto. Lo que sí se recalcula y se guarda es el
 * estado *efectivo* de la venta y de la cuenta, que son solo una proyección de
 * este cálculo.
 */

import {
  isOwedState,
  type AccountState,
  type DetailState,
  type SaleState,
} from '@/domain/catalog/states';
import { ADJUSTMENT_CURRENCY, type CurrencyCode, type Minor } from '@/domain/shared/money';

// ─── Entradas ─────────────────────────────────────────────────────────────────

/** Un producto llevado por el cliente, en una venta o cargado directo a la cuenta */
export interface LedgerDetail {
  id: string;
  productId: string;
  /** Venta a la que pertenece; `null` si se cargó directo a la cuenta */
  saleId: string | null;
  /** Estado registrado: la memoria de cómo se llevó */
  state: DetailState;
  quantity: number;
  /** Unidades ya saldadas con abonos */
  paidQuantity: number;
  /** Precio unitario fijado al vender, ya descontada la promoción */
  unitPrice: Minor;
  currency: CurrencyCode;
  createdAt: string;
}

export interface LedgerSale {
  id: string;
  state: SaleState;
  /** Ajuste manual: negativo descuenta, positivo incrementa */
  adjustment: Minor;
  currency: CurrencyCode;
  createdAt: string;
}

export interface LedgerPayment {
  id: string;
  /** Compra que paga; `null` abona los productos sueltos */
  saleId: string | null;
  amount: Minor;
  currency: CurrencyCode;
  createdAt: string;
}

export interface LedgerInput {
  /** Todos los detalles del cliente: los de sus ventas y los sueltos */
  details: LedgerDetail[];
  payments: LedgerPayment[];
  /** Las ventas del cliente; de aquí sale el ajuste de cada bolsillo */
  sales: LedgerSale[];
}

// ─── Salidas ──────────────────────────────────────────────────────────────────

/** Un cargo del libro: el detalle, lo que costó y cuánto lleva saldado */
export interface LedgerEntry {
  detail: LedgerDetail;
  saleId: string | null;
  /** Lo que este detalle cargó a la cuenta */
  charge: Minor;
  /** Precio de las unidades ya marcadas como pagadas */
  settled: Minor;
  /** Precio de las unidades fiadas que siguen sin saldar */
  pending: Minor;
  paidUnits: number;
  pendingUnits: number;
  date: string;
}

export interface SaleLedger {
  charge: Minor;
  settled: Minor;
  pending: Minor;
  /** Ajuste manual de la venta que ya viene sumado a `charge` y `pending` */
  adjustment: Minor;
}

/**
 * Un bolsillo de la cuenta: una compra fiada (o los productos sueltos) con los
 * cargos que la componen y los abonos registrados contra ella. La plata de un
 * bolsillo no puede pagar los cargos de otro.
 */
export interface LedgerBucket {
  /** Id de la compra, o `LOOSE_BUCKET_ID` para los productos sueltos */
  id: string;
  saleId: string | null;
  sale: LedgerSale | null;
  entries: LedgerEntry[];
  payments: LedgerPayment[];
  /** Ajuste manual ya acotado a lo que este bolsillo fio */
  adjustment: Minor;
  /** Lo fiado en este bolsillo, ajuste incluido, sin descontar abonos */
  charge: Minor;
  settled: Minor;
  /** Lo que todavía debe cargar: productos sin saldar más ajuste */
  pending: Minor;
  /** Suma de los abonos registrados contra este bolsillo */
  paid: Minor;
  /** Abonos que todavía no se asignaron a ningún producto */
  available: Minor;
  /** Unidades marcadas como pagadas que se quedaron sin plata detrás */
  unbacked: Minor;
  /** Deuda vigente del bolsillo; nunca negativa */
  balance: Minor;
  /** Excedente: se abonó más de lo que costaba la compra */
  overpaid: Minor;
  /** Fecha del cargo más viejo, para atender las compras en orden */
  date: string;
}

export interface AccountLedger {
  entries: LedgerEntry[];
  byDetail: Record<string, LedgerEntry>;
  bySale: Record<string, SaleLedger>;
  entriesBySale: Record<string, LedgerEntry[]>;
  buckets: Record<string, LedgerBucket>;
  /** Los mismos bolsillos, del más viejo al más nuevo */
  bucketList: LedgerBucket[];
  totalCharged: Minor;
  totalSettled: Minor;
  totalPending: Minor;
  /** Precio completo de las compras que aún tienen algo pendiente */
  openCharged: Minor;
  /** Lo ya cubierto de esas compras */
  openPaid: Minor;
  totalPaid: Minor;
  available: Minor;
  /** Deuda vigente: lo pendiente menos lo disponible; nunca negativa */
  balance: Minor;
  overpaid: Minor;
  currency: CurrencyCode;
}

/** Bolsillo de los productos cargados directo a la cuenta */
export const LOOSE_BUCKET_ID = '';

// ─── Detalles ─────────────────────────────────────────────────────────────────

export function getDetailSubtotal(detail: LedgerDetail): Minor {
  return detail.unitPrice * detail.quantity;
}

/** Lo que este detalle cargó a la cuenta; 0 si se pagó en el momento */
export function getDetailCharge(detail: LedgerDetail): Minor {
  return isOwedState(detail.state) ? getDetailSubtotal(detail) : 0;
}

/** Unidades ya marcadas como pagadas, acotadas a la cantidad */
export function getDetailPaidUnits(detail: LedgerDetail): number {
  if (!isOwedState(detail.state)) return detail.quantity;
  return Math.max(0, Math.min(detail.paidQuantity, detail.quantity));
}

export function getDetailPendingUnits(detail: LedgerDetail): number {
  if (!isOwedState(detail.state)) return 0;
  return detail.quantity - getDetailPaidUnits(detail);
}

export function getDetailBucketId(detail: LedgerDetail): string {
  return detail.saleId ?? LOOSE_BUCKET_ID;
}

export function getPaymentBucketId(payment: LedgerPayment): string {
  return payment.saleId ?? LOOSE_BUCKET_ID;
}

// ─── Ajuste y saldo de un bolsillo ────────────────────────────────────────────

/** Ajuste manual de una venta, o 0 si su moneda no admite ajustes */
export function getSaleAdjustment(sale: Pick<LedgerSale, 'adjustment' | 'currency'>): Minor {
  return sale.currency === ADJUSTMENT_CURRENCY ? sale.adjustment : 0;
}

/**
 * Ajuste que la compra le suma (o resta) a su bolsillo. Solo cuenta si la
 * compra dejó algo fiado, y un descuento nunca pasa de lo fiado.
 */
function getBucketAdjustment(sale: LedgerSale | null, owedCharge: Minor): Minor {
  if (!sale || owedCharge <= 0) return 0;
  const adjustment = getSaleAdjustment(sale);
  return adjustment < 0 ? Math.max(adjustment, -owedCharge) : adjustment;
}

interface BucketBalance {
  goodsPending: Minor;
  pending: Minor;
  available: Minor;
  unbacked: Minor;
  balance: Minor;
  overpaid: Minor;
}

/**
 * Reparte el ajuste manual dentro de un bolsillo.
 *
 * Un **descuento** rebaja primero los productos que faltan por saldar; si
 * sobra (porque ya estaban marcados) pasa a respaldarlos, igual que un abono.
 *
 * Un **incremento** no cuelga de ninguna unidad, así que se cobra de último:
 * la plata abonada cubre primero la mercancía y solo lo que sobre lo salda.
 */
function resolveBucketBalance(input: {
  rawPending: Minor;
  settled: Minor;
  paid: Minor;
  adjustment: Minor;
}): BucketBalance {
  const { rawPending, settled, paid, adjustment } = input;

  const discount = Math.max(0, -adjustment);
  const surcharge = Math.max(0, adjustment);

  const goodsPending = Math.max(0, rawPending - discount);
  const leftoverDiscount = Math.max(0, discount - rawPending);
  const settledNet = Math.max(0, settled - leftoverDiscount);

  const available = Math.max(0, paid - settledNet);
  const unbacked = Math.max(0, settledNet - paid);

  const spare = Math.max(0, available - goodsPending);
  const pending = goodsPending + Math.max(0, surcharge - spare);

  return {
    goodsPending,
    pending,
    available,
    unbacked,
    balance: Math.max(0, pending + unbacked - available),
    overpaid: Math.max(0, spare - surcharge),
  };
}

function toTime(date: string): number {
  const time = new Date(date).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** Del más viejo al más nuevo */
function byDate(a: { date: string }, b: { date: string }): number {
  return toTime(a.date) - toTime(b.date);
}

function sumBy<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

// ─── Libro ────────────────────────────────────────────────────────────────────

function toEntry(detail: LedgerDetail): LedgerEntry {
  const owed = isOwedState(detail.state);
  const paidUnits = owed ? getDetailPaidUnits(detail) : 0;
  const pendingUnits = getDetailPendingUnits(detail);

  return {
    detail,
    saleId: detail.saleId,
    charge: getDetailCharge(detail),
    settled: paidUnits * detail.unitPrice,
    pending: pendingUnits * detail.unitPrice,
    paidUnits,
    pendingUnits,
    date: detail.createdAt,
  };
}

function emptyBucket(id: string, salesById: ReadonlyMap<string, LedgerSale>): LedgerBucket {
  const isLoose = id === LOOSE_BUCKET_ID;

  return {
    id,
    saleId: isLoose ? null : id,
    sale: isLoose ? null : (salesById.get(id) ?? null),
    entries: [],
    payments: [],
    adjustment: 0,
    charge: 0,
    settled: 0,
    pending: 0,
    paid: 0,
    available: 0,
    unbacked: 0,
    balance: 0,
    overpaid: 0,
    date: '',
  };
}

/** Reparte cargos y abonos en sus bolsillos y suma lo crudo, sin ajuste */
function groupIntoBuckets(
  entries: readonly LedgerEntry[],
  payments: readonly LedgerPayment[],
  salesById: ReadonlyMap<string, LedgerSale>,
): Record<string, LedgerBucket> {
  const buckets: Record<string, LedgerBucket> = {};
  const open = (id: string) => (buckets[id] ??= emptyBucket(id, salesById));

  for (const entry of entries) {
    const bucket = open(getDetailBucketId(entry.detail));
    bucket.entries.push(entry);
    bucket.charge += entry.charge;
    bucket.settled += entry.settled;
    bucket.pending += entry.pending;
    // `entries` viene ordenado, así que el primer cargo es también el más viejo
    bucket.date ||= entry.date;
  }

  for (const payment of payments) {
    // Un abono puede apuntar a una compra sin cargos: el bolsillo se abre igual
    // para que su plata no desaparezca del libro.
    const bucket = open(getPaymentBucketId(payment));
    bucket.payments.push(payment);
    bucket.paid += payment.amount;
  }

  return buckets;
}

/** Suma el ajuste de la compra al bolsillo y resuelve su saldo, en el lugar */
function settleBucket(bucket: LedgerBucket): void {
  bucket.adjustment = getBucketAdjustment(bucket.sale, bucket.charge);

  const resolved = resolveBucketBalance({
    rawPending: bucket.pending,
    settled: bucket.settled,
    paid: bucket.paid,
    adjustment: bucket.adjustment,
  });

  bucket.charge += bucket.adjustment;
  bucket.pending = resolved.pending;
  bucket.available = resolved.available;
  bucket.unbacked = resolved.unbacked;
  bucket.balance = resolved.balance;
  bucket.overpaid = resolved.overpaid;
}

function indexBySale(buckets: readonly LedgerBucket[]): Record<string, SaleLedger> {
  const bySale: Record<string, SaleLedger> = {};

  for (const { saleId, charge, settled, pending, adjustment } of buckets) {
    if (saleId) bySale[saleId] = { charge, settled, pending, adjustment };
  }

  return bySale;
}

function indexEntries(entries: readonly LedgerEntry[]) {
  const byDetail: Record<string, LedgerEntry> = {};
  const entriesBySale: Record<string, LedgerEntry[]> = {};

  for (const entry of entries) {
    byDetail[entry.detail.id] = entry;
    if (entry.saleId) (entriesBySale[entry.saleId] ??= []).push(entry);
  }

  return { byDetail, entriesBySale };
}

/** Compras abiertas: cuentan completas. Los sueltos cuentan por detalle. */
function computeOpenCharged(
  bySale: Readonly<Record<string, SaleLedger>>,
  entries: readonly LedgerEntry[],
): Minor {
  const openSales = Object.values(bySale).filter((sale) => sale.pending > 0);
  const openLoose = entries.filter((entry) => !entry.saleId && entry.pending > 0);

  return sumBy(openSales, (sale) => sale.charge) + sumBy(openLoose, (entry) => entry.charge);
}

/** La del primer cargo; si no hay, la del primer abono */
function pickCurrency(
  entries: readonly LedgerEntry[],
  payments: readonly LedgerPayment[],
  fallback: CurrencyCode,
): CurrencyCode {
  return (
    entries.find((entry) => entry.charge > 0)?.detail.currency ??
    payments[0]?.currency ??
    fallback
  );
}

export function buildAccountLedger(
  { details, payments, sales }: LedgerInput,
  fallbackCurrency: CurrencyCode = ADJUSTMENT_CURRENCY,
): AccountLedger {
  const entries = details.map(toEntry).sort(byDate);
  const salesById = new Map(sales.map((sale) => [sale.id, sale]));

  const buckets = groupIntoBuckets(entries, payments, salesById);
  for (const bucket of Object.values(buckets)) settleBucket(bucket);

  const bucketList = Object.values(buckets).sort(byDate);
  const bySale = indexBySale(Object.values(buckets));
  const { byDetail, entriesBySale } = indexEntries(entries);

  const balance = sumBy(bucketList, (bucket) => bucket.balance);
  const openCharged = computeOpenCharged(bySale, entries);

  return {
    entries,
    byDetail,
    bySale,
    entriesBySale,
    buckets,
    bucketList,
    totalCharged: sumBy(bucketList, (bucket) => bucket.charge),
    totalSettled: sumBy(entries, (entry) => entry.settled),
    totalPending: sumBy(bucketList, (bucket) => bucket.pending),
    openCharged,
    // Complemento del saldo, para que la resta de las tarjetas cuadre siempre
    openPaid: Math.max(0, openCharged - balance),
    totalPaid: sumBy(payments, (payment) => payment.amount),
    available: sumBy(bucketList, (bucket) => bucket.available),
    balance,
    overpaid: sumBy(bucketList, (bucket) => bucket.overpaid),
    currency: pickCurrency(entries, payments, fallbackCurrency),
  };
}

// ─── Sincronización de unidades pagadas ───────────────────────────────────────

export interface PaidUnitsChange {
  detailId: string;
  from: number;
  to: number;
}

/**
 * Ajustes automáticos de `paidQuantity` tras cualquier movimiento de la
 * cuenta, bolsillo por bolsillo:
 *
 *  1. **Soltar lo que perdió respaldo**, de la unidad más reciente a la más
 *     vieja, solo dentro de la compra que el pago abonaba.
 *  2. **Saldar lo que el abono cubre completo**: si el pendiente de la compra
 *     cabe entero en su propio saldo, se marca solo.
 *
 * Es puro: devuelve el diff, no escribe nada.
 */
export function planPaidUnitsSync(ledger: AccountLedger): PaidUnitsChange[] {
  return ledger.bucketList.flatMap(planBucketPaidUnits);
}

/** Unidades pagadas por detalle, mientras se planean los cambios */
type PaidUnits = Map<string, number>;

function planBucketPaidUnits(bucket: LedgerBucket): PaidUnitsChange[] {
  const owed = bucket.entries.filter((entry) => isOwedState(entry.detail.state));
  if (owed.length === 0) return [];

  // Lo fiado sin el ajuste: el reparto lo hace `resolveBucketBalance` a cada paso
  const charge = sumBy(owed, (entry) => entry.charge);
  const resolve = (settled: Minor) =>
    resolveBucketBalance({
      rawPending: charge - settled,
      settled,
      paid: bucket.paid,
      adjustment: bucket.adjustment,
    });

  const units: PaidUnits = new Map(owed.map((entry) => [entry.detail.id, entry.paidUnits]));
  const settled = sumBy(owed, (entry) => entry.settled);

  const stillBacked = resolve(settled).unbacked > 0
    ? releaseUnbackedUnits(owed, units, settled, bucket.paid)
    : settled;

  settleIfFullyCovered(owed, units, resolve(stillBacked));

  return diffPaidUnits(owed, units);
}

/**
 * 1. Suelta unidades marcadas, de la más reciente a la más vieja, hasta que lo
 * saldado vuelva a caber en lo abonado. Devuelve lo que queda saldado.
 *
 * Solo se llama si hay unidades sin respaldo. En ese caso el descuento ya no
 * alcanza a cubrirlas, así que el respaldo vuelve justo cuando lo saldado deja
 * de superar lo abonado; por eso basta comparar contra `paid`.
 */
function releaseUnbackedUnits(
  owed: readonly LedgerEntry[],
  units: PaidUnits,
  settled: Minor,
  paid: Minor,
): Minor {
  let remaining = settled;

  for (let i = owed.length - 1; i >= 0 && remaining > paid; i--) {
    const { id, unitPrice } = owed[i]!.detail;
    const marked = units.get(id) ?? 0;
    if (marked === 0 || unitPrice <= 0) continue;

    const released = Math.min(marked, Math.ceil((remaining - paid) / unitPrice));
    units.set(id, marked - released);
    remaining -= released * unitPrice;
  }

  return remaining;
}

/**
 * 2. La compra que su propio abono cubre entera se salda sola. El incremento
 * manual se cobra con plata, no con productos.
 */
function settleIfFullyCovered(
  owed: readonly LedgerEntry[],
  units: PaidUnits,
  { goodsPending, available }: BucketBalance,
): void {
  if (goodsPending > available) return;
  for (const entry of owed) units.set(entry.detail.id, entry.detail.quantity);
}

function diffPaidUnits(owed: readonly LedgerEntry[], units: PaidUnits): PaidUnitsChange[] {
  return owed.flatMap(({ detail, paidUnits }) => {
    const to = units.get(detail.id) ?? 0;
    return to === paidUnits ? [] : [{ detailId: detail.id, from: paidUnits, to }];
  });
}

/** Aplica el diff sobre los detalles en memoria, para rearmar el libro */
export function applyPaidUnitsChanges<T extends LedgerDetail>(
  details: T[],
  changes: PaidUnitsChange[],
): T[] {
  if (changes.length === 0) return details;

  const byId = new Map(changes.map((change) => [change.detailId, change.to]));

  return details.map((detail) => {
    const to = byId.get(detail.id);
    return to === undefined ? detail : { ...detail, paidQuantity: to };
  });
}

// ─── Consultas sobre el libro ─────────────────────────────────────────────────

export function getDetailPending(ledger: AccountLedger, detail: LedgerDetail): Minor {
  return (
    ledger.byDetail[detail.id]?.pending ?? getDetailPendingUnits(detail) * detail.unitPrice
  );
}

export function getDetailBucket(
  ledger: AccountLedger,
  detail: LedgerDetail,
): LedgerBucket | undefined {
  return ledger.buckets[getDetailBucketId(detail)];
}

/** Plata de *su* compra que se puede usar para marcar unidades del detalle */
export function getDetailAvailable(ledger: AccountLedger, detail: LedgerDetail): Minor {
  return getDetailBucket(ledger, detail)?.available ?? 0;
}

/** A qué apunta un abono: la deuda que sigue abierta o una compra ya saldada */
export type PaymentScope = 'CURRENT' | 'PAST';

export const PAYMENT_SCOPE_LABELS: Record<PaymentScope, string> = {
  CURRENT: 'Deuda Actual',
  PAST: 'Compra Pasada',
};

export function getPaymentScope(ledger: AccountLedger, payment: LedgerPayment): PaymentScope {
  const bucket = ledger.buckets[getPaymentBucketId(payment)];
  return (bucket?.balance ?? 0) > 0 ? 'CURRENT' : 'PAST';
}

/**
 * Tope de un abono: lo que su compra todavía debe, más lo que el propio pago
 * ya aportaba (al editarlo, esa plata vuelve a estar disponible).
 */
export function getPaymentMaxAmount(
  ledger: AccountLedger,
  bucketId: string,
  alreadyPaid: Minor = 0,
): Minor {
  return (ledger.buckets[bucketId]?.balance ?? 0) + alreadyPaid;
}

export function getSalePending(ledger: AccountLedger, sale: Pick<LedgerSale, 'id'>): Minor {
  return ledger.bySale[sale.id]?.pending ?? 0;
}

// ─── Estados efectivos ────────────────────────────────────────────────────────

export function getEffectiveDetailStateName(
  ledger: AccountLedger,
  detail: LedgerDetail,
): DetailState {
  if (!isOwedState(detail.state)) return detail.state;
  return getDetailPending(ledger, detail) > 0 ? detail.state : 'PAID';
}

/**
 * Cubierta por completo → PAID. Mientras quede algo pendiente conserva el
 * estado que sale de los estados *registrados* de sus detalles: uno solo →
 * ese; varios → COMBINED. Saldar parte no convierte un separado en combinado.
 */
export function getEffectiveSaleStateName(ledger: AccountLedger, sale: LedgerSale): SaleState {
  if (getSalePending(ledger, sale) === 0) return 'PAID';

  const states = new Set((ledger.entriesBySale[sale.id] ?? []).map((entry) => entry.detail.state));

  if (states.size === 0) return sale.state;
  if (states.size === 1) return [...states][0]!;
  return 'COMBINED';
}

/**
 * Estado de una cuenta según los estados de las ventas pendientes:
 *   sin pendientes → FREE · todas separadas → SEPARATE · todas a crédito →
 *   CREDIT · mezcla, o alguna combinada → COMBINED
 */
export function deriveAccountStateName(states: string[]): AccountState {
  const pending = states
    .map((state) => state.toUpperCase())
    .filter((state) => state.length > 0 && state !== 'PAID');

  if (pending.length === 0) return 'FREE';
  if (pending.includes('COMBINED')) return 'COMBINED';

  const unique = new Set(pending);
  if (unique.size > 1) return 'COMBINED';

  const [only] = [...unique];
  if (only === 'CREDIT' || only === 'SEPARATE') return only;

  return 'FREE';
}

/**
 * Sin deuda neta la cuenta queda libre aunque los productos no se hayan
 * marcado. Si aún debe, el estado sale de las ventas pendientes y de los
 * productos sueltos pendientes.
 */
export function deriveAccountStateFromLedger(
  ledger: AccountLedger,
  sales: LedgerSale[],
): AccountState {
  if (ledger.balance <= 0) return 'FREE';

  const saleStates = sales.map((sale) => getEffectiveSaleStateName(ledger, sale));
  const looseStates = ledger.entries
    .filter((entry) => !entry.saleId && entry.pending > 0)
    .map((entry) => entry.detail.state);

  return deriveAccountStateName([...saleStates, ...looseStates]);
}
