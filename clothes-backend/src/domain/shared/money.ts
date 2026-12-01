import * as z from 'zod';

/**
 * Dinero
 *
 * Todos los montos del dominio son enteros en **unidades mínimas** (centavos):
 * COP 120.000 se guarda como `12_000_000` y USD 12,50 como `1_250`. Así ninguna
 * suma arrastra errores de coma flotante.
 */

export const CURRENCIES = ['COP', 'USD'] as const;

export type CurrencyCode = (typeof CURRENCIES)[number];

/** Monto en unidades mínimas de su moneda */
export type Minor = number;

/** Unidades mínimas por unidad de la moneda */
export const MINOR_PER_MAJOR = 100;

/**
 * Paso al que se redondean los montos calculados (descuentos de promociones).
 * El negocio maneja pesos enteros; los dólares sí llevan centavos.
 */
const ROUNDING_STEP: Record<CurrencyCode, Minor> = {
  COP: 100,
  USD: 1,
};

/** Moneda en la que el negocio maneja los ajustes manuales de las ventas */
export const ADJUSTMENT_CURRENCY: CurrencyCode = 'COP';

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return CURRENCIES.includes(value as CurrencyCode);
}

/**
 * Monedas que el negocio acepta hoy. USD sigue modelado (esquema, redondeo,
 * libro de cuentas) pero está **apagado**: por ahora todo se vende en pesos y
 * se asume que los datos solo traen COP. Para reactivarlo basta con agregarlo
 * aquí; las entradas que reciben moneda validan con `currencyInput`.
 */
export const ENABLED_CURRENCIES: readonly CurrencyCode[] = ['COP'];

/** Moneda que se asume cuando una entrada no la trae */
export const DEFAULT_CURRENCY: CurrencyCode = 'COP';

export function isEnabledCurrency(
  value: unknown,
  enabled: readonly CurrencyCode[] = ENABLED_CURRENCIES,
): value is CurrencyCode {
  return isCurrencyCode(value) && enabled.includes(value);
}

function disabledCurrencyMessage(enabled: readonly CurrencyCode[]): string {
  return enabled.length === 1
    ? `Por ahora solo se admite la moneda ${enabled[0]}.`
    : `Moneda no admitida. Use una de: ${enabled.join(', ')}.`;
}

/** Campo de moneda para las entradas: ausente → `DEFAULT_CURRENCY`; deshabilitada → error */
export function currencyInput(enabled: readonly CurrencyCode[] = ENABLED_CURRENCIES) {
  const message = disabledCurrencyMessage(enabled);
  return z
    .string(message)
    .default(DEFAULT_CURRENCY)
    .refine((value) => isEnabledCurrency(value, enabled), message)
    .transform((value) => value as CurrencyCode);
}

/** Redondea un monto calculado al paso que maneja su moneda */
export function roundToCurrencyStep(amount: number, currency: CurrencyCode): Minor {
  const step = ROUNDING_STEP[currency];
  return Math.round(amount / step) * step;
}

/** `49.99` → `4999`. Solo para datos que llegan en unidades (migración, Excel) */
export function toMinorUnits(major: number): Minor {
  return Math.round(major * MINOR_PER_MAJOR);
}

/** `COP $50.000`: como lo mostraba la app anterior, para los mensajes de error */
export function formatMoney(currency: CurrencyCode, amount: Minor): string {
  return `${currency} $${(amount / MINOR_PER_MAJOR).toLocaleString('es-CO')}`;
}
