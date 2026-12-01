import { describe, expect, test } from 'bun:test';
import type { AccountSummary } from '@/features/accounts/api';
import { drawSummary, fitText, summaryFileName, summaryHeight, summaryShareText, summaryTitle } from '@/features/accounts/summary-image';
import { FakeContext2D } from '../support/fake-canvas';

const SUMMARY: AccountSummary = {
  saleId: 's-2',
  balance: 5_000_000,
  customerName: 'Ana Pérez',
  kind: 'sale',
  date: '2026-07-01T15:00:00.000Z',
  currency: 'COP',
  products: [{ name: 'Blusa roja', date: '2026-07-01T15:00:00.000Z', unitPrice: 4_000_000, quantity: 2, subtotal: 8_000_000 }],
  productsTotal: 8_000_000,
  payments: [{ date: '2026-07-02T15:00:00.000Z', amount: 3_000_000 }],
  paymentsTotal: 3_000_000,
  debt: 5_000_000,
};

describe('imagen del resumen', () => {
  test('dibuja cliente, productos, pagos y la resta que da la deuda', () => {
    const ctx = new FakeContext2D();
    drawSummary(ctx as unknown as CanvasRenderingContext2D, SUMMARY);

    expect(ctx.texts).toEqual(
      expect.arrayContaining([
        'Ana Pérez',
        'Venta del día 1 jul 2026',
        'PRODUCTOS',
        'Blusa roja',
        '$40.000',
        '2',
        '$80.000',
        'PAGOS',
        '2 jul 2026',
        '$30.000',
        'Saldo pendiente',
        '- COP $30.000',
        'COP $50.000',
      ]),
    );
  });

  test('sin deuda dice saldada y sin filas lo avisa', () => {
    const ctx = new FakeContext2D();
    drawSummary(ctx as unknown as CanvasRenderingContext2D, { ...SUMMARY, products: [], payments: [], productsTotal: 0, paymentsTotal: 0, debt: 0 });
    expect(ctx.texts).toEqual(expect.arrayContaining(['Sin productos registrados', 'Sin pagos registrados', 'Deuda saldada']));
  });

  test('el alto crece con las filas', () => {
    const more = { ...SUMMARY, products: [...SUMMARY.products, ...SUMMARY.products] };
    expect(summaryHeight(more) - summaryHeight(SUMMARY)).toBe(30);
  });

  test('un texto que no cabe se corta con puntos suspensivos', () => {
    const ctx = new FakeContext2D() as unknown as CanvasRenderingContext2D;
    expect(fitText(ctx, 'Blusa', 80)).toBe('Blusa');
    expect(fitText(ctx, 'Blusa de seda roja', 80)).toBe('Blusa de…');
  });

  test('título, archivo y mensaje para compartir', () => {
    expect(summaryTitle({ ...SUMMARY, kind: 'loose' })).toBe('Productos de la cuenta · 1 jul 2026');
    expect(summaryFileName(SUMMARY, new Date('2026-11-30T12:00:00.000Z'))).toBe('resumen-ana-perez-2026-11-30.png');
    expect(summaryShareText(SUMMARY)).toBe(
      'Hola Ana Pérez, este es el resumen de tu venta del día 1 jul 2026. Saldo pendiente: COP $50.000.',
    );
    expect(summaryShareText({ ...SUMMARY, debt: 0 })).toContain('La compra queda al día, sin saldo pendiente.');
  });
});
