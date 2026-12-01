import { describe, expect, test } from 'bun:test';
import { isValidRangeOn, toDayKey } from '@/domain/shared/dates';
import { roundToCurrencyStep, toMinorUnits } from '@/domain/shared/money';

describe('toDayKey', () => {
  test('una fecha sin hora se devuelve tal cual', () => {
    expect(toDayKey('2026-07-01')).toBe('2026-07-01');
  });

  test('un instante se convierte al día de Bogotá', () => {
    expect(toDayKey('2026-07-01T03:00:00.000Z')).toBe('2026-06-30');
    expect(toDayKey(new Date('2026-07-01T05:00:00.000Z'))).toBe('2026-07-01');
  });

  test('una fecha inválida es un error', () => {
    expect(() => toDayKey('no-es-fecha')).toThrow(RangeError);
  });
});

describe('isValidRangeOn', () => {
  test('incluye los extremos y respeta los lados abiertos', () => {
    expect(isValidRangeOn('2026-07-01', '2026-07-31', '2026-07-01')).toBe(true);
    expect(isValidRangeOn('2026-07-01', '2026-07-31', '2026-07-31')).toBe(true);
    expect(isValidRangeOn('2026-07-01', '2026-07-31', '2026-08-01')).toBe(false);
    expect(isValidRangeOn(null, null, '1999-01-01')).toBe(true);
  });
});

describe('dinero', () => {
  test('toMinorUnits convierte sin errores de coma flotante', () => {
    expect(toMinorUnits(49.99)).toBe(4999);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(toMinorUnits(120_000)).toBe(12_000_000);
  });

  test('COP redondea a pesos y USD a centavos', () => {
    expect(roundToCurrencyStep(260_026, 'COP')).toBe(260_000);
    expect(roundToCurrencyStep(260_050, 'COP')).toBe(260_100);
    expect(roundToCurrencyStep(125, 'USD')).toBe(125);
  });
});
