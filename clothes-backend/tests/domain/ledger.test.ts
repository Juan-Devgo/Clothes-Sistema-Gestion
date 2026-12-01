import { describe, expect, test } from 'bun:test';
import {
  LOOSE_BUCKET_ID,
  applyPaidUnitsChanges,
  buildAccountLedger,
  deriveAccountStateFromLedger,
  deriveAccountStateName,
  getDetailAvailable,
  getEffectiveDetailStateName,
  getEffectiveSaleStateName,
  getPaymentMaxAmount,
  getPaymentScope,
  getSalePending,
  planPaidUnitsSync,
} from '@/domain/ledger/ledger';
import { aDetail, aPayment, aSale, k } from '../support/ledger-builders';

describe('buildAccountLedger: cargos', () => {
  test('un detalle pagado de contado no carga nada a la cuenta', () => {
    const sale = aSale({ state: 'PAID' });
    const detail = aDetail({ saleId: sale.id, state: 'PAID', quantity: 2 });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.totalCharged).toBe(0);
    expect(ledger.totalPending).toBe(0);
    expect(ledger.balance).toBe(0);
    expect(ledger.entries[0]?.paidUnits).toBe(0);
    expect(ledger.entries[0]?.pendingUnits).toBe(0);
    expect(getEffectiveSaleStateName(ledger, sale)).toBe('PAID');
    expect(deriveAccountStateFromLedger(ledger, [sale])).toBe('FREE');
  });

  test('una compra fiada sin abonos debe su precio completo', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, quantity: 2, unitPrice: k(50) });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.totalCharged).toBe(k(100));
    expect(ledger.totalPending).toBe(k(100));
    expect(ledger.balance).toBe(k(100));
    expect(ledger.openCharged).toBe(k(100));
    expect(ledger.openPaid).toBe(0);
    expect(getSalePending(ledger, sale)).toBe(k(100));
    expect(getEffectiveSaleStateName(ledger, sale)).toBe('CREDIT');
    expect(deriveAccountStateFromLedger(ledger, [sale])).toBe('CREDIT');
  });

  test('las unidades pagadas se acotan a la cantidad del detalle', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, quantity: 2, paidQuantity: 5 });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.entries[0]?.paidUnits).toBe(2);
    expect(ledger.entries[0]?.pendingUnits).toBe(0);
  });

  test('ordena los cargos y los bolsillos del más viejo al más nuevo', () => {
    const newer = aSale({ createdAt: '2026-07-10T15:00:00.000Z' });
    const older = aSale({ createdAt: '2026-07-01T15:00:00.000Z' });
    const details = [
      aDetail({ saleId: newer.id, createdAt: '2026-07-10T15:00:00.000Z' }),
      aDetail({ saleId: older.id, createdAt: '2026-07-01T15:00:00.000Z' }),
    ];

    const ledger = buildAccountLedger({ details, payments: [], sales: [newer, older] });

    expect(ledger.bucketList.map((bucket) => bucket.id)).toEqual([older.id, newer.id]);
    expect(ledger.entries.map((entry) => entry.saleId)).toEqual([older.id, newer.id]);
  });

  test('la moneda sale del primer detalle que cargó algo', () => {
    const details = [
      aDetail({ state: 'PAID', currency: 'USD' }),
      aDetail({ state: 'CREDIT', currency: 'COP', createdAt: '2026-07-05T15:00:00.000Z' }),
    ];

    const ledger = buildAccountLedger({ details, payments: [], sales: [] });

    expect(ledger.currency).toBe('COP');
  });

  test('sin cargos ni pagos usa la moneda por defecto', () => {
    expect(buildAccountLedger({ details: [], payments: [], sales: [] }).currency).toBe('COP');
  });
});

describe('buildAccountLedger: bolsillos', () => {
  test('un abono parcial queda disponible en el bolsillo de su compra', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, quantity: 2, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(30) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });
    const bucket = ledger.buckets[sale.id];

    expect(bucket?.paid).toBe(k(30));
    expect(bucket?.available).toBe(k(30));
    expect(bucket?.balance).toBe(k(70));
    expect(ledger.balance).toBe(k(70));
    expect(ledger.totalPaid).toBe(k(30));
    expect(ledger.openPaid).toBe(k(30));
    expect(getDetailAvailable(ledger, detail)).toBe(k(30));
  });

  test('el excedente de una compra no tapa la deuda de otra', () => {
    const paidSale = aSale({ createdAt: '2026-07-01T15:00:00.000Z' });
    const openSale = aSale({ createdAt: '2026-07-05T15:00:00.000Z' });
    const details = [
      aDetail({ saleId: paidSale.id, unitPrice: k(50), createdAt: paidSale.createdAt }),
      aDetail({ saleId: openSale.id, unitPrice: k(40), createdAt: openSale.createdAt }),
    ];
    const payments = [aPayment({ saleId: paidSale.id, amount: k(80) })];

    const ledger = buildAccountLedger({ details, payments, sales: [paidSale, openSale] });

    expect(ledger.buckets[paidSale.id]?.overpaid).toBe(k(30));
    expect(ledger.buckets[paidSale.id]?.balance).toBe(0);
    expect(ledger.buckets[openSale.id]?.balance).toBe(k(40));
    expect(ledger.balance).toBe(k(40));
    expect(ledger.overpaid).toBe(k(30));
  });

  test('los productos cargados directo a la cuenta van al bolsillo suelto', () => {
    const loose = aDetail({ saleId: null, unitPrice: k(20) });
    const payment = aPayment({ saleId: null, amount: k(5) });

    const ledger = buildAccountLedger({ details: [loose], payments: [payment], sales: [] });
    const bucket = ledger.buckets[LOOSE_BUCKET_ID];

    expect(bucket?.saleId).toBeNull();
    expect(bucket?.balance).toBe(k(15));
    expect(ledger.openCharged).toBe(k(20));
  });

  test('un abono a una compra sin cargos abre su bolsillo igual', () => {
    const sale = aSale();
    const payment = aPayment({ saleId: sale.id, amount: k(10) });

    const ledger = buildAccountLedger({ details: [], payments: [payment], sales: [sale] });

    expect(ledger.buckets[sale.id]?.paid).toBe(k(10));
    expect(ledger.buckets[sale.id]?.overpaid).toBe(k(10));
    expect(ledger.totalPaid).toBe(k(10));
  });

  test('las unidades marcadas sin plata detrás vuelven a ser deuda', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, quantity: 2, paidQuantity: 2, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(50) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });

    expect(ledger.buckets[sale.id]?.unbacked).toBe(k(50));
    expect(ledger.buckets[sale.id]?.balance).toBe(k(50));
  });
});

describe('buildAccountLedger: ajuste manual', () => {
  test('un descuento rebaja lo pendiente de la compra', () => {
    const sale = aSale({ adjustment: -k(20) });
    const detail = aDetail({ saleId: sale.id, quantity: 2, unitPrice: k(50) });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.buckets[sale.id]?.adjustment).toBe(-k(20));
    expect(ledger.buckets[sale.id]?.charge).toBe(k(80));
    expect(ledger.bySale[sale.id]?.pending).toBe(k(80));
    expect(ledger.balance).toBe(k(80));
  });

  test('un descuento nunca pasa de lo que se fio', () => {
    const sale = aSale({ adjustment: -k(500) });
    const detail = aDetail({ saleId: sale.id, unitPrice: k(50) });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.buckets[sale.id]?.adjustment).toBe(-k(50));
    expect(ledger.buckets[sale.id]?.charge).toBe(0);
    expect(ledger.balance).toBe(0);
  });

  test('un descuento sobrante respalda las unidades ya marcadas', () => {
    const sale = aSale({ adjustment: -k(20) });
    const detail = aDetail({ saleId: sale.id, quantity: 2, paidQuantity: 2, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(80) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });

    expect(ledger.buckets[sale.id]?.unbacked).toBe(0);
    expect(ledger.buckets[sale.id]?.balance).toBe(0);
  });

  test('un incremento se cobra después de la mercancía', () => {
    const sale = aSale({ adjustment: k(10) });
    const detail = aDetail({ saleId: sale.id, quantity: 2, paidQuantity: 2, unitPrice: k(50) });

    const short = buildAccountLedger({
      details: [detail],
      payments: [aPayment({ saleId: sale.id, amount: k(100) })],
      sales: [sale],
    });
    expect(short.buckets[sale.id]?.pending).toBe(k(10));
    expect(short.balance).toBe(k(10));
    expect(getEffectiveSaleStateName(short, sale)).toBe('CREDIT');

    const covered = buildAccountLedger({
      details: [detail],
      payments: [aPayment({ saleId: sale.id, amount: k(110) })],
      sales: [sale],
    });
    expect(covered.balance).toBe(0);
    expect(getEffectiveSaleStateName(covered, sale)).toBe('PAID');
  });

  test('una venta en otra moneda no lleva ajuste', () => {
    const sale = aSale({ adjustment: -k(20), currency: 'USD' });
    const detail = aDetail({ saleId: sale.id, unitPrice: k(50), currency: 'USD' });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.buckets[sale.id]?.adjustment).toBe(0);
    expect(ledger.balance).toBe(k(50));
  });

  test('el ajuste no cuenta si la compra no dejó nada fiado', () => {
    const sale = aSale({ state: 'PAID', adjustment: k(10) });
    const detail = aDetail({ saleId: sale.id, state: 'PAID' });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(ledger.buckets[sale.id]?.adjustment).toBe(0);
    expect(ledger.balance).toBe(0);
  });
});

describe('planPaidUnitsSync', () => {
  test('no cambia nada si el abono no cubre la compra completa', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, quantity: 2, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(30) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });

    expect(planPaidUnitsSync(ledger)).toEqual([]);
  });

  test('salda sola la compra que su abono cubre entera', () => {
    const sale = aSale();
    const first = aDetail({ saleId: sale.id, quantity: 2, unitPrice: k(50) });
    const second = aDetail({ saleId: sale.id, quantity: 1, unitPrice: k(20) });
    const payment = aPayment({ saleId: sale.id, amount: k(120) });
    const details = [first, second];

    const ledger = buildAccountLedger({ details, payments: [payment], sales: [sale] });
    const changes = planPaidUnitsSync(ledger);

    expect(changes).toEqual([
      { detailId: first.id, from: 0, to: 2 },
      { detailId: second.id, from: 0, to: 1 },
    ]);

    const settled = buildAccountLedger({
      details: applyPaidUnitsChanges(details, changes),
      payments: [payment],
      sales: [sale],
    });

    expect(settled.totalSettled).toBe(k(120));
    expect(settled.balance).toBe(0);
    expect(getEffectiveSaleStateName(settled, sale)).toBe('PAID');
    expect(getEffectiveDetailStateName(settled, first)).toBe('PAID');
    expect(deriveAccountStateFromLedger(settled, [sale])).toBe('FREE');
  });

  test('suelta de la más reciente a la más vieja las unidades sin respaldo', () => {
    const sale = aSale();
    const older = aDetail({
      saleId: sale.id,
      quantity: 1,
      paidQuantity: 1,
      unitPrice: k(30),
      createdAt: '2026-07-01T15:00:00.000Z',
    });
    const newer = aDetail({
      saleId: sale.id,
      quantity: 2,
      paidQuantity: 2,
      unitPrice: k(20),
      createdAt: '2026-07-03T15:00:00.000Z',
    });
    const payment = aPayment({ saleId: sale.id, amount: k(45) });

    const ledger = buildAccountLedger({
      details: [older, newer],
      payments: [payment],
      sales: [sale],
    });

    expect(planPaidUnitsSync(ledger)).toEqual([{ detailId: newer.id, from: 2, to: 0 }]);
  });

  test('borrar el abono de una compra no reabre otra', () => {
    const old = aSale({ createdAt: '2026-07-01T15:00:00.000Z' });
    const current = aSale({ createdAt: '2026-07-05T15:00:00.000Z' });
    const oldDetail = aDetail({
      saleId: old.id,
      paidQuantity: 1,
      unitPrice: k(50),
      createdAt: old.createdAt,
    });
    const currentDetail = aDetail({
      saleId: current.id,
      paidQuantity: 1,
      unitPrice: k(40),
      createdAt: current.createdAt,
    });
    // El abono de la compra vieja se eliminó; el de la actual sigue
    const payments = [aPayment({ saleId: current.id, amount: k(40) })];

    const ledger = buildAccountLedger({
      details: [oldDetail, currentDetail],
      payments,
      sales: [old, current],
    });

    expect(planPaidUnitsSync(ledger)).toEqual([{ detailId: oldDetail.id, from: 1, to: 0 }]);
  });

  test('ignora los detalles pagados de contado', () => {
    const sale = aSale({ state: 'PAID' });
    const detail = aDetail({ saleId: sale.id, state: 'PAID', quantity: 3 });

    const ledger = buildAccountLedger({ details: [detail], payments: [], sales: [sale] });

    expect(planPaidUnitsSync(ledger)).toEqual([]);
  });

  test('applyPaidUnitsChanges sin cambios devuelve los mismos detalles', () => {
    const details = [aDetail()];
    expect(applyPaidUnitsChanges(details, [])).toBe(details);
  });
});

describe('estados efectivos', () => {
  test('una compra que mezcla separado y crédito es combinada', () => {
    const sale = aSale({ state: 'COMBINED' });
    const details = [
      aDetail({ saleId: sale.id, state: 'SEPARATE' }),
      aDetail({ saleId: sale.id, state: 'CREDIT' }),
    ];

    const ledger = buildAccountLedger({ details, payments: [], sales: [sale] });

    expect(getEffectiveSaleStateName(ledger, sale)).toBe('COMBINED');
    expect(deriveAccountStateFromLedger(ledger, [sale])).toBe('COMBINED');
  });

  test('saldar parte de una compra separada no la vuelve combinada', () => {
    const sale = aSale({ state: 'SEPARATE' });
    const details = [
      aDetail({ saleId: sale.id, state: 'SEPARATE', paidQuantity: 1 }),
      aDetail({ saleId: sale.id, state: 'SEPARATE' }),
    ];
    const payments = [aPayment({ saleId: sale.id, amount: k(50) })];

    const ledger = buildAccountLedger({ details, payments, sales: [sale] });

    expect(getEffectiveSaleStateName(ledger, sale)).toBe('SEPARATE');
  });

  test('una venta sin detalles en el libro conserva su estado registrado', () => {
    const sale = aSale({ state: 'SEPARATE' });
    const other = aSale();
    const ledger = buildAccountLedger({
      details: [aDetail({ saleId: other.id })],
      payments: [],
      sales: [sale, other],
    });

    // Sin bolsillo propio no tiene pendiente: cuenta como pagada
    expect(getEffectiveSaleStateName(ledger, sale)).toBe('PAID');
  });

  test('los productos sueltos pendientes pesan en el estado de la cuenta', () => {
    const sale = aSale({ state: 'SEPARATE' });
    const details = [
      aDetail({ saleId: sale.id, state: 'SEPARATE' }),
      aDetail({ saleId: null, state: 'CREDIT' }),
    ];

    const ledger = buildAccountLedger({ details, payments: [], sales: [sale] });

    expect(deriveAccountStateFromLedger(ledger, [sale])).toBe('COMBINED');
  });

  test('sin deuda neta la cuenta queda libre aunque nada esté marcado', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, unitPrice: k(50) });
    const payments = [aPayment({ saleId: sale.id, amount: k(50) })];

    const ledger = buildAccountLedger({ details: [detail], payments, sales: [sale] });

    expect(deriveAccountStateFromLedger(ledger, [sale])).toBe('FREE');
  });

  test('deriveAccountStateName', () => {
    expect(deriveAccountStateName([])).toBe('FREE');
    expect(deriveAccountStateName(['PAID', 'PAID'])).toBe('FREE');
    expect(deriveAccountStateName(['SEPARATE', 'PAID'])).toBe('SEPARATE');
    expect(deriveAccountStateName(['CREDIT'])).toBe('CREDIT');
    expect(deriveAccountStateName(['CREDIT', 'SEPARATE'])).toBe('COMBINED');
    expect(deriveAccountStateName(['COMBINED'])).toBe('COMBINED');
  });
});

describe('abonos', () => {
  test('un abono es de la deuda actual mientras su compra deba algo', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(20) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });

    expect(getPaymentScope(ledger, payment)).toBe('CURRENT');
    expect(getPaymentMaxAmount(ledger, sale.id)).toBe(k(30));
    expect(getPaymentMaxAmount(ledger, sale.id, payment.amount)).toBe(k(50));
  });

  test('un abono de una compra saldada es de una compra pasada', () => {
    const sale = aSale();
    const detail = aDetail({ saleId: sale.id, unitPrice: k(50) });
    const payment = aPayment({ saleId: sale.id, amount: k(50) });

    const ledger = buildAccountLedger({ details: [detail], payments: [payment], sales: [sale] });

    expect(getPaymentScope(ledger, payment)).toBe('PAST');
    expect(getPaymentMaxAmount(ledger, sale.id, payment.amount)).toBe(k(50));
  });
});
