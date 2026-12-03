/**
 * Un número del motor (`int8`, `numeric`, que llegan como `bigint` o texto)
 * como `number` de JS. El dinero va en enteros de unidades mínimas: un entero
 * que no cabe sin perder precisión es un error, no un redondeo silencioso.
 */
export function toSafeNumber(value: bigint | number | string): number {
  const number = Number(value);
  if (typeof value === 'string' && value.trim() === '') throw new RangeError('Valor numérico vacío');
  if (!Number.isFinite(number)) throw new RangeError(`Valor numérico inválido: ${String(value)}`);
  if (Number.isInteger(number) && !Number.isSafeInteger(number)) {
    throw new RangeError(`Entero fuera del rango seguro de JavaScript: ${String(value)}`);
  }
  return number;
}
