import * as z from 'zod';
import {
  DETAIL_STATES,
  PAYMENT_METHODS,
  type DetailState,
  type PaymentMethod,
  type SaleState,
} from '@/domain/catalog/states';
import { REQUIRED } from '@/domain/shared/fields';
import { listSpec } from '@/domain/shared/list-query';
import type { CurrencyCode, Minor } from '@/domain/shared/money';
import { parseOrThrow } from '@/domain/shared/validation';

/**
 * Ventas, sus detalles y los abonos
 *
 * Una venta guarda el **estado efectivo** (proyección del libro de cuentas) y
 * cada detalle el **registrado** (cómo se llevó el producto). El precio
 * unitario queda fijado al vender con la promoción vigente ese día; cambiar el
 * producto o la promoción después no altera lo vendido.
 */

export interface SaleRecord {
  id: string;
  customerId: string;
  /** Solo obligatorio si algo se pagó de contado (`saleNeedsMethod`) */
  method: PaymentMethod | null;
  state: SaleState;
  /** Ajuste manual: negativo descuenta, positivo incrementa */
  adjustmentMinor: Minor;
  currency: CurrencyCode;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface DetailRecord {
  id: string;
  productId: string;
  saleId: string | null;
  /** Cuenta a la que se cargó; solo los fiados */
  accountId: string | null;
  quantity: number;
  paidQuantity: number;
  state: DetailState;
  listPriceMinor: Minor;
  unitPriceMinor: Minor;
  currency: CurrencyCode;
  promoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  accountId: string;
  /** Compra que abona; `null` abona los productos sueltos de la cuenta */
  saleId: string | null;
  method: PaymentMethod;
  amountMinor: Minor;
  currency: CurrencyCode;
  createdAt: string;
  updatedAt: string;
}

export interface SaleListItem extends SaleRecord {
  customer: { id: string; firstName: string; lastName: string };
  /** Precio de los productos más el ajuste */
  totalMinor: Minor;
  /** Abonos registrados contra esta compra */
  paidMinor: Minor;
  productsCount: number;
  paymentsCount: number;
}

export interface DetailView extends DetailRecord {
  productName: string;
}

/** Lo que el libro dice de la compra (su bolsillo); en cero si no fio nada */
export interface SaleBalance {
  charge: Minor;
  settled: Minor;
  pending: Minor;
  paid: Minor;
  available: Minor;
  balance: Minor;
  overpaid: Minor;
  adjustment: Minor;
}

export interface SaleView extends SaleListItem {
  details: DetailView[];
  payments: PaymentRecord[];
  ledger: SaleBalance;
}

export const SALE_LIST = listSpec(['customer', 'description'], ['createdAt', 'totalMinor', 'state', 'method']);

// ─── Entrada ──────────────────────────────────────────────────────────────────

export const integer = (message = 'Debe ser entero') => z.number('Debe ser un número').refine(Number.isInteger, message);

export const METHOD_REQUIRED = 'El método de pago es requerido';

export const paymentMethod = z
  .string(REQUIRED)
  .min(1, { message: METHOD_REQUIRED, abort: true })
  .refine(PAYMENT_METHODS.is, 'Método de pago no válido.')
  .transform((value) => value as PaymentMethod);

/** Método de una venta: vacío o `null` es «sin método»; `undefined` sigue siendo «no vino» */
export const optionalPaymentMethod = z.preprocess(
  (value) => (value === '' ? null : value),
  paymentMethod.nullish(),
);

/**
 * Solo lo pagado de contado necesita método: lo que se fio o se separó no ha
 * recibido dinero todavía (sus abonos llevan el suyo).
 */
export function saleNeedsMethod(states: readonly DetailState[]): boolean {
  return states.includes('PAID');
}

/** Estados de los productos aunque la lista no sea válida (la regla del método corre igual) */
function statesOf(items: unknown): DetailState[] {
  if (!Array.isArray(items)) return [];
  return items.map((item: { state?: unknown } | null) => (item?.state ?? 'PAID') as DetailState);
}

export const saleItem = z.object({
  productId: z.string(REQUIRED).min(1, 'El producto es requerido'),
  quantity: integer().positive('La cantidad debe ser mayor a 0'),
  state: z
    .string('Debe ser texto')
    .default('PAID')
    .refine(DETAIL_STATES.is, 'Estado no válido.')
    .transform((value) => value as DetailState),
});

// Mismas reglas y mensajes que `clothes/types/sale/schemas.ts`
const createSaleSchema = z.object({
  customerId: z.string(REQUIRED).trim().min(1, 'El cliente es requerido'),
  method: optionalPaymentMethod.transform((value) => value ?? null),
  description: z
    .string('Debe ser texto')
    .trim()
    .max(500, 'La descripción es demasiado larga')
    .nullish()
    .transform((value) => value ?? ''),
  adjustmentMinor: integer().default(0),
  items: z.array(saleItem, 'Los productos son requeridos').min(1, 'Los productos son requeridos'),
  firstPayment: z
    .object({ amountMinor: integer().positive('El monto debe ser mayor a 0'), method: paymentMethod })
    .nullish()
    .transform((value) => value ?? null),
}).refine((sale) => sale.method !== null || !saleNeedsMethod(statesOf(sale.items)), {
  path: ['method'],
  message: METHOD_REQUIRED,
  // También cuando otro campo falla, para mostrar todos los errores juntos
  when: () => true,
});

export interface SaleItemInput {
  productId: string;
  quantity: number;
  state?: string;
}

export interface CreateSaleInput {
  customerId: string;
  method?: string | null;
  description?: string | null;
  adjustmentMinor?: number;
  items: SaleItemInput[];
  /** Abono que el cliente deja al llevarse lo fiado */
  firstPayment?: { amountMinor: number; method: string } | null;
}

export type NewSale = z.output<typeof createSaleSchema>;

export function parseNewSale(input: CreateSaleInput): NewSale {
  return parseOrThrow(createSaleSchema, input);
}

/** Estado de una venta según los estados registrados de sus detalles: uno solo → ese; varios → COMBINED */
export function saleStateOf(states: readonly DetailState[]): SaleState {
  const unique = new Set(states);
  if (unique.size === 1) return [...unique][0]!;
  return unique.size === 0 ? 'PAID' : 'COMBINED';
}
