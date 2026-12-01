import { describe, expect, test } from 'bun:test';
import { ValidationError } from '@/domain/shared/errors';
import {
  CURRENCIES,
  DEFAULT_CURRENCY,
  ENABLED_CURRENCIES,
  currencyInput,
  isEnabledCurrency,
} from '@/domain/shared/money';
import { parseOrThrow } from '@/domain/shared/validation';
import * as z from 'zod';

describe('monedas habilitadas', () => {
  test('USD sigue modelado, pero solo COP está habilitada', () => {
    expect(CURRENCIES).toContain('USD');
    expect(ENABLED_CURRENCIES).toEqual(['COP']);
    expect(DEFAULT_CURRENCY).toBe('COP');
  });

  test('isEnabledCurrency rechaza USD y valores desconocidos', () => {
    expect(isEnabledCurrency('COP')).toBe(true);
    expect(isEnabledCurrency('USD')).toBe(false);
    expect(isEnabledCurrency('EUR')).toBe(false);
    expect(isEnabledCurrency(undefined)).toBe(false);
  });

  test('isEnabledCurrency acepta otra lista para cuando se reactive USD', () => {
    expect(isEnabledCurrency('USD', ['COP', 'USD'])).toBe(true);
  });
});

describe('currencyInput', () => {
  const schema = z.object({ currency: currencyInput() });

  test('sin moneda usa COP', () => {
    expect(parseOrThrow(schema, {})).toEqual({ currency: 'COP' });
  });

  test('COP pasa', () => {
    expect(parseOrThrow(schema, { currency: 'COP' })).toEqual({ currency: 'COP' });
  });

  test('USD se rechaza con un mensaje claro', () => {
    try {
      parseOrThrow(schema, { currency: 'USD' });
      throw new Error('debió fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).fieldErrors).toEqual({
        currency: ['Por ahora solo se admite la moneda COP.'],
      });
    }
  });

  test('con USD habilitado lo acepta', () => {
    const withUsd = z.object({ currency: currencyInput(['COP', 'USD']) });
    expect(parseOrThrow(withUsd, { currency: 'USD' })).toEqual({ currency: 'USD' });
  });
});
