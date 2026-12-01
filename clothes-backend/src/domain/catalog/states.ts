/**
 * Estados y métodos de pago
 *
 * En Strapi eran colecciones; aquí son valores fijos del dominio. La base los
 * protege con `CHECK` y las etiquetas viven en este archivo.
 */

interface CatalogEntry {
  label: string;
  description: string;
}

function catalog<const T extends Record<string, CatalogEntry>>(entries: T) {
  const values = Object.keys(entries) as (keyof T & string)[];
  return {
    values,
    entries,
    is: (value: unknown): value is keyof T & string =>
      typeof value === 'string' && Object.hasOwn(entries, value),
  };
}

/** Estado de una venta y de cada uno de sus detalles */
export const SALE_STATES = catalog({
  PAID: {
    label: 'Pagado',
    description: 'Los productos han sido pagados en su totalidad.',
  },
  CREDIT: {
    label: 'Crédito',
    description: 'Los productos los ha llevado el cliente y están en deuda.',
  },
  SEPARATE: {
    label: 'Separado',
    description: 'Los productos están en la bodega hasta que el cliente pague.',
  },
  COMBINED: {
    label: 'Combinado',
    description:
      'Algunos productos se encuentran en distintos estados dentro del mismo detalle de productos.',
  },
});

export type SaleState = (typeof SALE_STATES.values)[number];

/** Los detalles comparten los estados de la venta */
export const DETAIL_STATES = SALE_STATES;
export type DetailState = SaleState;

export const ACCOUNT_STATES = catalog({
  FREE: { label: 'Libre', description: 'Cuenta que no debe nada.' },
  SEPARATE: { label: 'Separado', description: 'Cuenta que tiene sólo separados.' },
  CREDIT: { label: 'Crédito', description: 'Cuenta que sólo tiene créditos.' },
  COMBINED: { label: 'Combinado', description: 'Cuenta que tiene separados y créditos.' },
});

export type AccountState = (typeof ACCOUNT_STATES.values)[number];

export const PAYMENT_METHODS = catalog({
  CASH: { label: 'Efectivo', description: 'Método de pago de tipo efectivo de contado.' },
  ADDI: {
    label: 'Addi',
    description:
      'Método de pago de tipo transacción que se puede pagar a cuotas a través de la plataforma ADDI.',
  },
  DAVIPLATA: {
    label: 'Daviplata',
    description: 'Método de pago de tipo transacción que llega a la cuenta de DAVIPLATA.',
  },
  NEQUI: {
    label: 'Nequi',
    description: 'Método de pago de tipo transacción que llega a la cuenta de NEQUI.',
  },
  SISTECREDITO: {
    label: 'Sistecrédito',
    description: 'Método de pago de tipo crédito a través de SISTECRÉDITO.',
  },
});

export type PaymentMethod = (typeof PAYMENT_METHODS.values)[number];

export const PRODUCT_STATES = catalog({
  STOCK: { label: 'Con Stock', description: 'El producto actualmente cuenta con stock.' },
  NO_STOCK: { label: 'Sin Stock', description: 'El producto actualmente no cuenta con stock.' },
  RETIRED: { label: 'Retirado', description: 'El producto fue retirado.' },
});

export type ProductState = (typeof PRODUCT_STATES.values)[number];

export const SUPPLY_STATES = catalog({
  STOCK: {
    label: 'Con Stock',
    description: 'Estado de un insumo cuando tiene stock y está disponible.',
  },
  NO_STOCK: {
    label: 'Sin Stock',
    description: 'Estado de un insumo cuando no tiene stock y no está disponible.',
  },
  RETIRED: {
    label: 'Retirado',
    description: 'Estado de un insumo cuando está retirado y no está disponible.',
  },
});

export type SupplyState = (typeof SUPPLY_STATES.values)[number];

/** Estados que dejan algo fiado: la venta o el detalle carga a la cuenta */
const OWED_STATES: readonly SaleState[] = ['CREDIT', 'SEPARATE', 'COMBINED'];

export function isOwedState(state: string | null | undefined): boolean {
  return OWED_STATES.includes((state ?? '').toUpperCase() as SaleState);
}
