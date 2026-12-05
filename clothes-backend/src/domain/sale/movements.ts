import * as z from 'zod';
import { REQUIRED } from '@/domain/shared/fields';
import { parseOrThrow } from '@/domain/shared/validation';
import { integer, optionalPaymentMethod, paymentMethod, saleItem } from './sale';

/**
 * Entradas de lo que mueve una cuenta después de vender: abonos, unidades
 * pagadas, productos cargados a una compra, edición de la venta y sus notas.
 * Mismos mensajes que los esquemas de `clothes/types/*`.
 */

const description = z.string('Debe ser texto').trim().max(500, 'La descripción es demasiado larga');
const items = z.array(saleItem, 'Los productos son requeridos').min(1, 'Los productos son requeridos');

const amountMinor = integer().positive('El monto debe ser mayor a 0');

const newPaymentSchema = z.object({
  amountMinor,
  method: paymentMethod,
  // Sin compra el abono va a los productos sueltos de la cuenta
  saleId: z
    .string('Debe ser texto')
    .nullish()
    .transform((value) => value || null),
});

const paymentChangesSchema = z.object({ amountMinor: amountMinor.optional(), method: paymentMethod.optional() });

const paidUnitsSchema = z.object({ paidQuantity: integer() });

const accountProductsSchema = z.object({
  // El detalle siempre cuelga de una compra: desde ella se ve qué se llevó el cliente ese día
  saleId: z.string(REQUIRED).trim().min(1, 'La compra es requerida'),
  items,
});

const saleChangesSchema = z.object({
  // `null` (o vacío) deja la venta sin método; sin el campo no cambia
  method: optionalPaymentMethod,
  description: description.nullish().transform((value) => (value === null ? '' : value)),
  adjustmentMinor: integer().optional(),
  // Los que traen `id` son detalles que ya estaban; los demás se agregan
  items: z.array(saleItem.extend({ id: z.string('Debe ser texto').optional() }), 'Los productos son requeridos')
    .min(1, 'Los productos son requeridos')
    .optional(),
});

const saleNoteSchema = z.object({
  description: z.string(REQUIRED).trim().min(1, 'La descripción es requerida').max(500, 'La descripción es demasiado larga'),
  productNames: z.array(z.string('Debe ser texto').trim()).default([]),
});

export interface NewPaymentInput {
  amountMinor: number;
  method: string;
  saleId?: string | null;
}
export type PaymentChangesInput = Partial<Omit<NewPaymentInput, 'saleId'>>;
export interface PaidUnitsInput {
  paidQuantity: number;
}
export interface AccountProductsInput {
  saleId: string;
  items: { productId: string; quantity: number; state?: string }[];
}
export interface SaleChangesInput {
  method?: string | null;
  description?: string | null;
  adjustmentMinor?: number;
  items?: { id?: string; productId: string; quantity: number; state?: string }[];
}
export interface SaleNoteInput {
  description: string;
  productNames?: string[];
}

export const parseNewPayment = (input: NewPaymentInput) => parseOrThrow(newPaymentSchema, input);
export const parsePaymentChanges = (input: PaymentChangesInput) => parseOrThrow(paymentChangesSchema, input);
export const parsePaidUnits = (input: PaidUnitsInput) => parseOrThrow(paidUnitsSchema, input);
export const parseAccountProducts = (input: AccountProductsInput) => parseOrThrow(accountProductsSchema, input);
export const parseSaleChanges = (input: SaleChangesInput) => parseOrThrow(saleChangesSchema, input);
export const parseSaleNote = (input: SaleNoteInput) => parseOrThrow(saleNoteSchema, input);
