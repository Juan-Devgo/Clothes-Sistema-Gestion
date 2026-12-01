import { describe, expect, test } from 'bun:test';
import {
  getApplicablePromo,
  getPromoDiscountAmount,
  resolveProductPricing,
  type PricingPromo,
} from '@/domain/pricing/pricing';

function aPromo(overrides: Partial<PricingPromo> = {}): PricingPromo {
  return {
    id: overrides.id ?? 'promo-1',
    name: 'Promo',
    discountType: 'percentage',
    discountValue: 10,
    validFrom: '2026-07-01',
    validTo: '2026-07-31',
    ...overrides,
  };
}

const COP = (pesos: number) => pesos * 100;
const ON = '2026-07-15T15:00:00.000Z';

describe('getPromoDiscountAmount', () => {
  test('porcentaje sobre el precio', () => {
    expect(getPromoDiscountAmount(aPromo({ discountValue: 26 }), COP(120_000), 'COP')).toBe(
      COP(31_200),
    );
  });

  test('en COP redondea a pesos enteros', () => {
    // 26 % de 10.001 = 2.600,26
    expect(getPromoDiscountAmount(aPromo({ discountValue: 26 }), COP(10_001), 'COP')).toBe(
      COP(2_600),
    );
  });

  test('en USD redondea a centavos', () => {
    // 10 % de 12,50 = 1,25
    expect(getPromoDiscountAmount(aPromo({ discountValue: 10 }), 1250, 'USD')).toBe(125);
  });

  test('un porcentaje mayor a 100 se trata como 100', () => {
    expect(getPromoDiscountAmount(aPromo({ discountValue: 150 }), COP(5_000), 'COP')).toBe(
      COP(5_000),
    );
  });

  test('un monto fijo nunca deja el precio en negativo', () => {
    const promo = aPromo({ discountType: 'fixed', discountValue: COP(20_000) });
    expect(getPromoDiscountAmount(promo, COP(15_000), 'COP')).toBe(COP(15_000));
  });

  test('sin valor o sin precio no descuenta', () => {
    expect(getPromoDiscountAmount(aPromo({ discountValue: 0 }), COP(1_000), 'COP')).toBe(0);
    expect(getPromoDiscountAmount(aPromo(), 0, 'COP')).toBe(0);
  });
});

describe('getApplicablePromo', () => {
  test('elige la que más descuenta, sin acumular', () => {
    const small = aPromo({ id: 'small', discountValue: 10 });
    const big = aPromo({ id: 'big', discountType: 'fixed', discountValue: COP(30_000) });

    const promo = getApplicablePromo(COP(100_000), 'COP', [small, big], ON);

    expect(promo?.id).toBe('big');
  });

  test('ignora las promociones fuera de vigencia', () => {
    const expired = aPromo({ validFrom: '2026-06-01', validTo: '2026-06-30' });
    expect(getApplicablePromo(COP(100_000), 'COP', [expired], ON)).toBeNull();
  });

  test('la vigencia incluye sus extremos', () => {
    const promo = aPromo({ validFrom: '2026-07-15', validTo: '2026-07-15' });
    expect(getApplicablePromo(COP(100_000), 'COP', [promo], '2026-07-15')).not.toBeNull();
  });

  test('la vigencia se evalúa en la hora de Colombia', () => {
    // 03:00 UTC del 1 de julio todavía es 30 de junio en Bogotá
    const promo = aPromo({ validFrom: '2026-07-01', validTo: '2026-07-31' });
    expect(getApplicablePromo(COP(100_000), 'COP', [promo], '2026-07-01T03:00:00.000Z')).toBeNull();
    expect(
      getApplicablePromo(COP(100_000), 'COP', [promo], '2026-07-01T05:00:00.000Z'),
    ).not.toBeNull();
  });

  test('una vigencia abierta por un extremo vale de ese lado', () => {
    const promo = aPromo({ validFrom: null, validTo: '2026-07-31' });
    expect(getApplicablePromo(COP(100_000), 'COP', [promo], '2020-01-01')).not.toBeNull();
  });

  test('ante un empate se queda con la primera', () => {
    const first = aPromo({ id: 'first' });
    const second = aPromo({ id: 'second' });
    expect(getApplicablePromo(COP(100_000), 'COP', [first, second], ON)?.id).toBe('first');
  });
});

describe('resolveProductPricing', () => {
  test('devuelve el precio de lista, el final y la promoción aplicada', () => {
    const promo = aPromo({ discountValue: 20 });

    const pricing = resolveProductPricing(
      { price: COP(50_000), currency: 'COP', promos: [promo] },
      ON,
    );

    expect(pricing).toEqual({
      basePrice: COP(50_000),
      finalPrice: COP(40_000),
      discount: COP(10_000),
      promo,
      hasDiscount: true,
      currency: 'COP',
    });
  });

  test('sin promoción vigente vale el precio de lista', () => {
    const pricing = resolveProductPricing(
      { price: COP(50_000), currency: 'COP', promos: [] },
      ON,
    );

    expect(pricing.finalPrice).toBe(COP(50_000));
    expect(pricing.promo).toBeNull();
    expect(pricing.hasDiscount).toBe(false);
  });
});
