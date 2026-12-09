import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { formatMoney } from '@/lib/format';
import { installFakeCanvas } from '../support/fake-canvas';
import { dataResponse, fakeApi, noContent, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const COP = (minor: number) => formatMoney(minor, 'COP');
const DAY = '2026-07-01T15:00:00.000Z';

const ANA = {
  id: 'c-1',
  firstName: 'Ana',
  lastName: 'Pérez',
  phone: '+573001111111',
  email: null,
  birthdate: null,
  tastes: null,
  account: { id: 'acc-c-1', state: 'CREDIT' },
  createdAt: DAY,
};

const bucket = {
  id: 'b-1',
  saleId: 's-2',
  date: DAY,
  charge: 8_000_000,
  settled: 0,
  pending: 8_000_000,
  paid: 11_000_000,
  available: 8_000_000,
  balance: 5_000_000,
  overpaid: 0,
  adjustment: 0,
};

const ACCOUNT = {
  id: 'acc-c-1',
  customerId: 'c-1',
  state: 'CREDIT',
  currency: 'COP',
  balance: 5_000_000,
  totalCharged: 8_000_000,
  totalPaid: 3_000_000,
  available: 0,
  overpaid: 0,
  buckets: [bucket],
};

const PAYMENT = {
  id: 'pay-1',
  accountId: 'acc-c-1',
  saleId: 's-2',
  method: 'NEQUI',
  amountMinor: 3_000_000,
  currency: 'COP',
  createdAt: '2026-07-02T15:00:00.000Z',
  updatedAt: '2026-07-02T15:00:00.000Z',
};

const DETAIL = {
  id: 'd-2',
  productId: 'p-1',
  productName: 'Blusa roja',
  saleId: 's-2',
  accountId: 'acc-c-1',
  quantity: 2,
  paidQuantity: 0,
  state: 'SEPARATE',
  listPriceMinor: 4_000_000,
  unitPriceMinor: 4_000_000,
  currency: 'COP',
  promoId: null,
  createdAt: DAY,
  updatedAt: DAY,
};

const SALE = {
  id: 's-2',
  customerId: 'c-1',
  customer: { id: 'c-1', firstName: 'Ana', lastName: 'Pérez' },
  method: 'NEQUI',
  state: 'CREDIT',
  adjustmentMinor: 0,
  currency: 'COP',
  description: '',
  totalMinor: 8_000_000,
  paidMinor: 3_000_000,
  productsCount: 1,
  paymentsCount: 1,
  createdAt: DAY,
  updatedAt: DAY,
};

const option = (id: string, name: string) => ({
  id,
  name,
  priceMinor: 6_000_000,
  currency: 'COP',
  stock: 4,
  state: 'STOCK',
  categoryCode: null,
  subcategoryCode: null,
  createdAt: DAY,
  updatedAt: DAY,
  pricing: { basePrice: 6_000_000, finalPrice: 6_000_000, discount: 0, promo: null, hasDiscount: false, currency: 'COP' },
});

const base = {
  ...signedIn,
  'GET /customers': () => page([ANA]),
  'GET /customers/c-1/account': () => dataResponse(ACCOUNT),
  'GET /customers/c-1/sales': () => dataResponse([SALE]),
  'GET /customers/c-1/events': () => dataResponse([]),
  'GET /accounts/acc-c-1/payments': () => dataResponse([PAYMENT]),
  'GET /accounts/acc-c-1/products': () => dataResponse([DETAIL]),
  'GET /sales/methods': () =>
    dataResponse([
      { code: 'CASH', label: 'Efectivo' },
      { code: 'NEQUI', label: 'Nequi' },
    ]),
  'GET /sales/states': () =>
    dataResponse([
      { code: 'PAID', label: 'Pagado' },
      { code: 'CREDIT', label: 'Crédito' },
      { code: 'SEPARATE', label: 'Separado' },
      { code: 'COMBINED', label: 'Combinado' },
    ]),
};

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });

async function openAccount(user: ReturnType<typeof userEvent.setup>) {
  renderApp('/control-panel/customers');
  await user.click(await screen.findByRole('button', { name: 'Ver cuenta de Ana Pérez' }));
  return dialogNamed('Cuenta de Ana Pérez');
}

describe('cuenta: pagos', () => {
  test('es la pestaña inicial y dice a qué compra abona cada pago', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    const account = await openAccount(user);

    expect(within(account).getByRole('tab', { name: 'Pagos' }).getAttribute('aria-selected')).toBe('true');
    const row = (await within(account).findByText('Compra del 1 jul 2026')).closest('tr')!;
    expect(within(row).getByText(COP(3_000_000))).toBeDefined();
    expect(within(row).getByText('Nequi')).toBeDefined();
    expect(within(row).getByText('2 jul 2026')).toBeDefined();
  });

  test('registra un pago a la compra con deuda', async () => {
    api = fakeApi({ ...base, 'POST /accounts/acc-c-1/payments': () => dataResponse(PAYMENT, 201) });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(await within(account).findByRole('button', { name: 'Nuevo Pago' }));
    const form = dialogNamed('Nuevo Pago');
    expect((within(form).getByLabelText(/^Aplica a/) as HTMLSelectElement).value).toBe('s-2');
    expect(within(form).getByLabelText(/^Monto/).getAttribute('step')).toBe('1000');
    await user.type(within(form).getByLabelText(/^Monto/), '20000');
    await user.selectOptions(within(form).getByLabelText(/^Método/), 'CASH');
    await user.click(within(form).getByRole('button', { name: 'Registrar Pago' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /accounts/acc-c-1/payments')[0]?.body).toEqual({ amountMinor: 2_000_000, method: 'CASH', saleId: 's-2' }),
    );
    expect(await screen.findByText('¡Pago registrado exitosamente!')).toBeDefined();
  });

  test('un pago nuevo no pasa de lo que debe la compra', async () => {
    api = fakeApi({ ...base, 'POST /accounts/acc-c-1/payments': () => dataResponse(PAYMENT, 201) });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(await within(account).findByRole('button', { name: 'Nuevo Pago' }));
    const form = dialogNamed('Nuevo Pago');
    const amount = within(form).getByLabelText(/^Monto/);
    expect(amount.getAttribute('max')).toBe('50000');
    await user.type(amount, '50001');
    await user.selectOptions(within(form).getByLabelText(/^Método/), 'CASH');
    await user.click(within(form).getByRole('button', { name: 'Registrar Pago' }));

    expect(await within(form).findByText(`No puede pasar de lo que debe: ${COP(5_000_000)}.`)).toBeDefined();
    expect(api!.callsTo('POST /accounts/acc-c-1/payments')).toHaveLength(0);

    await user.clear(amount);
    await user.type(amount, '50000');
    await user.click(within(form).getByRole('button', { name: 'Registrar Pago' }));
    await waitFor(() => expect(api!.callsTo('POST /accounts/acc-c-1/payments')[0]?.body).toMatchObject({ amountMinor: 5_000_000 }));
  });

  test('sin deuda no deja registrar pagos', async () => {
    api = fakeApi({ ...base, 'GET /customers/c-1/account': () => dataResponse({ ...ACCOUNT, balance: 0, buckets: [] }) });
    const user = userEvent.setup();
    const account = await openAccount(user);

    const button = (await within(account).findByRole('button', { name: 'Nuevo Pago' })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Esta cuenta no tiene deuda pendiente.');
  });

  test('edita y elimina un pago', async () => {
    api = fakeApi({
      ...base,
      'PATCH /payments/pay-1': () => dataResponse(PAYMENT),
      'DELETE /payments/pay-1': noContent,
    });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(await within(account).findByRole('button', { name: `Editar pago ${COP(3_000_000)}` }));
    const form = dialogNamed('Edición Pago');
    expect(within(form).queryByLabelText(/^Aplica a/)).toBeNull();
    const amount = within(form).getByLabelText(/^Monto/);
    await user.clear(amount);
    await user.type(amount, '25000');
    await user.click(within(form).getByRole('button', { name: 'Guardar Cambios' }));
    await waitFor(() => expect(api!.callsTo('PATCH /payments/pay-1')[0]?.body).toEqual({ amountMinor: 2_500_000, method: 'NEQUI' }));
    expect(await screen.findByText('¡Pago actualizado exitosamente!')).toBeDefined();

    await user.click(within(account).getByRole('button', { name: `Eliminar pago ${COP(3_000_000)}` }));
    await user.click(within(dialogNamed('Eliminar Pago')).getByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByText('¡Pago eliminado exitosamente!')).toBeDefined();
    expect(api.callsTo('DELETE /payments/pay-1')).toHaveLength(1);
  });
});

describe('cuenta: compras', () => {
  test('lista las compras con su saldo y abre los detalles', async () => {
    api = fakeApi({ ...base, 'GET /sales/s-2': () => dataResponse({ ...SALE, details: [DETAIL], payments: [PAYMENT], ledger: bucket }) });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(within(account).getByRole('tab', { name: 'Compras' }));
    // El total también está en la tarjeta "Total cargado": se busca en la pestaña
    const panel = within(account).getByRole('tabpanel');
    const row = (await within(panel).findByText(COP(8_000_000))).closest('tr')!;
    expect(within(row).getByText('Crédito')).toBeDefined();
    expect(within(row).getByText(COP(5_000_000))).toBeDefined();
    await user.click(within(row).getByRole('button', { name: 'Ver detalles de la compra del 1 jul 2026' }));
    expect(await within(dialogNamed('Detalles de la Venta')).findByText('Blusa roja')).toBeDefined();
  });
});

describe('cuenta: productos', () => {
  test('paga unidades con el saldo de la compra', async () => {
    api = fakeApi({ ...base, 'PUT /details/d-2/paid-units': () => dataResponse({ ...DETAIL, paidQuantity: 1 }) });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(within(account).getByRole('tab', { name: 'Productos' }));
    const row = (await within(account).findByText('Blusa roja')).closest('tr')!;
    expect(within(row).getByText('0 / 2')).toBeDefined();
    await user.click(within(row).getByRole('button', { name: 'Pagar unidades de Blusa roja' }));

    const modal = dialogNamed('Pago de unidades');
    // El saldo alcanza para las dos: arranca en el máximo
    expect(within(modal).getByText('2')).toBeDefined();
    expect((within(modal).getByRole('button', { name: 'Agregar una unidad' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(modal).getByRole('button', { name: 'Quitar una unidad' }));
    expect(within(modal).getByText('Se descuenta').nextElementSibling!.textContent).toBe(COP(4_000_000));
    await user.click(within(modal).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(api!.callsTo('PUT /details/d-2/paid-units')[0]?.body).toEqual({ paidQuantity: 1 }));
    expect(await screen.findByText('Unidades pagadas actualizadas.')).toBeDefined();
  });

  test('quita un producto de la cuenta', async () => {
    api = fakeApi({ ...base, 'DELETE /details/d-2': noContent });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(within(account).getByRole('tab', { name: 'Productos' }));
    await user.click(await within(account).findByRole('button', { name: 'Eliminar Blusa roja de la cuenta' }));
    await user.click(within(dialogNamed('Eliminación Detalle Producto')).getByRole('button', { name: 'Eliminar' }));

    expect(await screen.findByText('¡Producto eliminado exitosamente!')).toBeDefined();
    expect(api.callsTo('DELETE /details/d-2')).toHaveLength(1);
  });

  test('carga productos a una compra abierta', async () => {
    api = fakeApi({
      ...base,
      'GET /products/options': () => dataResponse([option('p-2', 'Pantalón')]),
      'POST /accounts/acc-c-1/products': () => dataResponse([DETAIL], 201),
    });
    const user = userEvent.setup();
    const account = await openAccount(user);

    await user.click(within(account).getByRole('tab', { name: 'Productos' }));
    await user.click(await within(account).findByRole('button', { name: 'Agregar Producto' }));
    const form = dialogNamed('Nuevo Producto');
    expect((within(form).getByLabelText(/^Compra/) as HTMLSelectElement).value).toBe('s-2');
    await user.click(within(form).getByRole('button', { name: 'Seleccionar productos' }));
    const picker = dialogNamed('Seleccionar Productos');
    await user.click(await within(picker).findByRole('checkbox', { name: 'Seleccionar Pantalón' }));
    await user.click(within(picker).getByRole('button', { name: 'Confirmar (1)' }));
    expect(within(form).getByLabelText(/^Total a cargar/).textContent).toBe(COP(6_000_000));
    await user.click(within(form).getByRole('button', { name: 'Agregar Producto' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /accounts/acc-c-1/products')[0]?.body).toEqual({
        saleId: 's-2',
        items: [{ productId: 'p-2', quantity: 1, state: 'CREDIT' }],
      }),
    );
    expect(await screen.findByText('¡Producto agregado exitosamente!')).toBeDefined();
  });
});

describe('cuenta: resumen', () => {
  const summaryOf = (saleId: string, debt: number, date: string) => ({
    saleId,
    balance: debt,
    customerName: 'Ana Pérez',
    kind: 'sale',
    date,
    currency: 'COP',
    products: [{ name: 'Blusa roja', date, unitPrice: 4_000_000, quantity: 2, subtotal: 8_000_000 }],
    productsTotal: 8_000_000,
    payments: [{ date, amount: 8_000_000 - debt }],
    paymentsTotal: 8_000_000 - debt,
    debt,
  });
  // Del más nuevo al más viejo, como el backend: se propone el que debe
  const SUMMARIES = [summaryOf('s-3', 0, '2026-07-05T15:00:00.000Z'), summaryOf('s-2', 5_000_000, DAY)];
  const withSummaries = { ...base, 'GET /accounts/acc-c-1/summaries': () => dataResponse(SUMMARIES) };

  let canvas: ReturnType<typeof installFakeCanvas>;
  beforeEach(() => {
    canvas = installFakeCanvas();
  });
  afterEach(() => {
    canvas.restore();
    Reflect.deleteProperty(navigator, 'canShare');
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  async function openSummary(user: ReturnType<typeof userEvent.setup>) {
    const account = await openAccount(user);
    await user.click(await within(account).findByRole('button', { name: 'Generar resumen' }));
    const dialog = dialogNamed('Resumen de la compra');
    await within(dialog).findByRole('img', { name: 'Resumen de la venta del día 1 jul 2026 de Ana Pérez' });
    return dialog;
  }

  test('muestra la imagen de la compra que debe y deja elegir otra', async () => {
    api = fakeApi(withSummaries);
    const user = userEvent.setup();
    const dialog = await openSummary(user);

    // La vista previa es el PNG que se comparte: se dibujó la compra elegida
    expect(canvas.contexts.at(-1)!.texts).toContain(COP(5_000_000));

    await user.selectOptions(within(dialog).getByLabelText('Compra a resumir'), 's-3');
    expect(await within(dialog).findByRole('img', { name: 'Resumen de la venta del día 5 jul 2026 de Ana Pérez' })).toBeDefined();
    expect(canvas.contexts.at(-1)!.texts).toContain('Deuda saldada');
  });

  test('descarga el PNG', async () => {
    api = fakeApi(withSummaries);
    const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const user = userEvent.setup();
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Descargar PNG' }));
    const anchor = click.mock.contexts.at(-1) as unknown as HTMLAnchorElement;
    expect(anchor.download).toMatch(/^resumen-ana-perez-\d{4}-\d{2}-\d{2}\.png$/);
    expect(await screen.findByText('Resumen descargado.')).toBeDefined();
    click.mockRestore();
  });

  test('copia la imagen al portapapeles para pegarla en cualquier chat', async () => {
    api = fakeApi(withSummaries);
    const open = spyOn(window, 'open').mockImplementation(() => null);
    const user = userEvent.setup();
    // Después de `setup`, que pone su propio portapapeles
    const write = mock((_items: ClipboardItem[]) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Copiar' }));
    expect(await screen.findByText('Imagen copiada al portapapeles.')).toBeDefined();
    expect(write.mock.calls[0]![0][0]!.types).toEqual(['image/png']);
    // Solo copia: no abre ningún chat
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  test('avisa si el navegador no deja copiar la imagen', async () => {
    api = fakeApi(withSummaries);
    const user = userEvent.setup();
    const write = mock(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Copiar' }));
    expect(await screen.findByText('No se pudo copiar la imagen: descárgala con «Descargar PNG».')).toBeDefined();
  });

  test('comparte la imagen con las apps del sistema cuando se puede', async () => {
    api = fakeApi(withSummaries);
    const share = mock((_data: ShareData) => Promise.resolve());
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const user = userEvent.setup();
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Compartir por WhatsApp' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const data = share.mock.calls[0]![0];
    expect(data.files?.[0]?.type).toBe('image/png');
    expect(data.text).toContain(`Saldo pendiente: ${COP(5_000_000)}`);
  });

  test('en escritorio copia la imagen y abre el chat: se pega con Ctrl+V', async () => {
    api = fakeApi(withSummaries);
    const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const open = spyOn(window, 'open').mockImplementation(() => null);
    const user = userEvent.setup();
    // Después de `setup`, que pone su propio portapapeles
    const write = mock((_items: ClipboardItem[]) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Compartir por WhatsApp' }));
    expect(await screen.findByText('Imagen copiada: pégala en el chat de WhatsApp (Ctrl+V).')).toBeDefined();
    expect(write.mock.calls[0]![0][0]!.types).toEqual(['image/png']);
    expect(String(open.mock.calls[0]![0]).startsWith('https://wa.me/573001111111?text=')).toBe(true);
    // Copiada, no hace falta bajarla
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
    open.mockRestore();
  });

  test('si no se puede copiar, baja la imagen y abre el chat del cliente', async () => {
    api = fakeApi(withSummaries);
    const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const open = spyOn(window, 'open').mockImplementation(() => null);
    const user = userEvent.setup();
    const write = mock(() => Promise.reject(new DOMException('Document is not focused.', 'NotAllowedError')));
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    const dialog = await openSummary(user);

    await user.click(within(dialog).getByRole('button', { name: 'Compartir por WhatsApp' }));
    expect(await screen.findByText('Resumen descargado: adjúntalo en el chat de WhatsApp.')).toBeDefined();
    expect(click).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0]![0]).startsWith('https://wa.me/573001111111?text=')).toBe(true);
    click.mockRestore();
    open.mockRestore();
  });
});
