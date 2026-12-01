import { describe, expect, test } from 'bun:test';
import { formatDate, formatMoney } from '@/lib/format';

describe('formatMoney', () => {
  test('COP: pesos enteros con punto de miles', () => {
    expect(formatMoney(12_000_000, 'COP')).toBe('COP $120.000');
  });

  test('USD: con centavos', () => {
    expect(formatMoney(1_250, 'USD')).toBe('USD $12,50');
  });

  test('negativos llevan el signo delante del símbolo', () => {
    expect(formatMoney(-500_000, 'COP')).toBe('COP -$5.000');
  });
});

describe('formatDate', () => {
  test('sin fecha devuelve "-"', () => {
    expect(formatDate(undefined)).toBe('-');
    expect(formatDate(null)).toBe('-');
    expect(formatDate('')).toBe('-');
  });

  test('fecha sin hora no se corre de día', () => {
    expect(formatDate('2026-07-21')).toBe('21 jul 2026');
  });

  test('fecha con hora se muestra en hora de Bogotá', () => {
    // 02:00 UTC del 22 es todavía el 21 en Bogotá (UTC-5)
    expect(formatDate('2026-07-22T02:00:00.000Z')).toBe('21 jul 2026');
  });

  test('fecha inválida devuelve "-"', () => {
    expect(formatDate('fecha-rota')).toBe('-');
  });
});
