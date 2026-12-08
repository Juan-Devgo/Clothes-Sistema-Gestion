import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { PAYMENT_METHOD_COLORS } from '@/features/sales/api';
import { formatMoney } from '@/lib/format';
import { dataResponse, fakeApi, noContent, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const ANA = { id: 'c-1', firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' };

const sale = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  customerId: ANA.id,
  customer: { id: ANA.id, firstName: 'Ana', lastName: 'Pérez' },
  method: 'CASH',
  state: 'PAID',
  adjustmentMinor: 0,
  currency: 'COP',
  description: '',
  totalMinor: 10_000_000,
  paidMinor: 0,
  productsCount: 1,
  paymentsCount: 0,
  createdAt: '2026-07-01T15:00:00.000Z',
  updatedAt: '2026-07-01T15:00:00.000Z',
  ...extra,
});

const PAID = sale('s-1');
const OWED = sale('s-2', {
  customer: { id: 'c-2', firstName: 'Luis', lastName: 'Gómez' },
  method: 'NEQUI',
  state: 'CREDIT',
  totalMinor: 5_000_000,
  paidMinor: 1_000_000,
  paymentsCount: 1,
});

const detail = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  productId: 'p-1',
  productName: 'Blusa roja',
  saleId: 's-1',
  accountId: null,
  quantity: 2,
  paidQuantity: 2,
  state: 'PAID',
  listPriceMinor: 5_000_000,
  unitPriceMinor: 5_000_000,
  currency: 'COP',
  promoId: null,
  createdAt: '2026-07-01T15:00:00.000Z',
  updatedAt: '2026-07-01T15:00:00.000Z',
  ...extra,
});

const PAID_VIEW = {
  ...PAID,
  details: [detail('d-1')],
  payments: [],
  ledger: { charge: 0, settled: 0, pending: 0, paid: 0, available: 0, balance: 0, overpaid: 0, adjustment: 0 },
};

const OWED_VIEW = {
  ...OWED,
  details: [detail('d-2', { saleId: 's-2', accountId: 'a-2', quantity: 1, paidQuantity: 0, state: 'CREDIT' })],
  payments: [
    { id: 'pay-1', accountId: 'a-2', saleId: 's-2', method: 'NEQUI', amountMinor: 1_000_000, currency: 'COP', createdAt: '2026-07-02T15:00:00.000Z', updatedAt: '2026-07-02T15:00:00.000Z' },
  ],
  ledger: { charge: 5_000_000, settled: 0, pending: 5_000_000, paid: 1_000_000, available: 1_000_000, balance: 4_000_000, overpaid: 0, adjustment: 0 },
};

const option = (id: string, name: string, priceMinor: number, finalPrice = priceMinor) => ({
  id,
  name,
  priceMinor,
  currency: 'COP',
  stock: 5,
  state: 'STOCK',
  categoryCode: 'CLOTHES',
  subcategoryCode: null,
  createdAt: '2026-07-01T15:00:00.000Z',
  updatedAt: '2026-07-01T15:00:00.000Z',
  pricing: { basePrice: priceMinor, finalPrice, discount: priceMinor - finalPrice, promo: null, hasDiscount: finalPrice < priceMinor, currency: 'COP' },
});

const base = {
  ...signedIn,
  'GET /sales': () => page([PAID, OWED]),
  'GET /sales/s-1': () => dataResponse(PAID_VIEW),
  'GET /sales/s-2': () => dataResponse(OWED_VIEW),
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
  'GET /customers': () => page([{ ...ANA, email: null, birthdate: null, tastes: null, account: { id: 'a-1', state: 'FREE' }, createdAt: '' }]),
  'GET /products/options': () => dataResponse([option('p-1', 'Blusa roja', 5_000_000, 4_000_000), option('p-2', 'Pantalón', 8_000_000)]),
};

/** `POST /sales` responde la venta y si lo fiado se sumó a otra compra */
const created = (data: object, mergedIntoSaleId: string | null, mergedCount: number) =>
  Response.json({ data, mergedIntoSaleId, mergedCount }, { status: 201 });

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const rowOf = async (text: string) => (await screen.findByText(text)).closest('tr')!;
const STATE_LABEL = /^Estado\s*\*$/;

async function pickCustomerAndProduct(user: ReturnType<typeof userEvent.setup>, form: HTMLElement) {
  await user.click(within(form).getByRole('button', { name: 'Seleccionar cliente' }));
  const customers = dialogNamed('Seleccionar Cliente');
  // Clic en la fila, no en el radio
  await user.click(await within(customers).findByText('Ana'));
  expect((within(customers).getByRole('radio', { name: 'Seleccionar Ana Pérez' }) as HTMLInputElement).checked).toBe(true);
  await user.click(within(customers).getByRole('button', { name: 'Confirmar' }));
  expect(within(form).getByText('Ana Pérez')).toBeDefined();

  await user.click(within(form).getByRole('button', { name: 'Seleccionar productos' }));
  const products = dialogNamed('Seleccionar Productos');
  // Clic en la fila, no en el checkbox
  await user.click(await within(products).findByText('Blusa roja'));
  expect((within(products).getByRole('checkbox', { name: 'Seleccionar Blusa roja' }) as HTMLInputElement).checked).toBe(true);
  await user.click(within(products).getByRole('button', { name: 'Confirmar (1)' }));
}

describe('ventas', () => {
  test('lista con cliente, monto, método, estado y fecha', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/sales');

    const owed = await rowOf('Luis Gómez');
    expect(within(owed).getByText(formatMoney(5_000_000, 'COP'))).toBeDefined();
    // Cada método con su color; sin método, gris
    expect(within(owed).getByText('Nequi').className).toContain(PAYMENT_METHOD_COLORS.NEQUI);
    expect(within(await rowOf('Ana Pérez')).getByText('Efectivo').className).toContain(PAYMENT_METHOD_COLORS.CASH);
    expect(within(owed).getByText('Crédito')).toBeDefined();
    expect(within(owed).getByText('1 jul 2026')).toBeDefined();
    expect(within(await rowOf('Ana Pérez')).getByText('Pagado')).toBeDefined();
  });

  test('una venta sin método muestra un guion en la lista', async () => {
    api = fakeApi({ ...base, 'GET /sales': () => page([{ ...OWED, method: null }]) });
    renderApp('/control-panel/sales');

    const row = await rowOf('Luis Gómez');
    expect(within(row).getByText('-')).toBeDefined();
    expect(within(row).queryByText('Sin método')).toBeNull();
  });

  test('crea una venta fiada con ajuste y pago inicial', async () => {
    api = fakeApi({ ...base, 'POST /sales': () => created(OWED, null, 0) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    await pickCustomerAndProduct(user, form);

    const quantity = within(form).getByLabelText('Cantidad de Blusa roja');
    await user.clear(quantity);
    await user.type(quantity, '2');
    // Precio con la promoción del día
    expect(within(form).getByLabelText(/^Monto/).textContent).toBe(formatMoney(8_000_000, 'COP'));
    expect(within(form).getByLabelText(/^Ajuste/).getAttribute('step')).toBe('1000');
    await user.type(within(form).getByLabelText(/^Ajuste/), '-5000');
    expect(within(form).getByLabelText(/^Monto/).textContent).toBe(formatMoney(7_500_000, 'COP'));

    expect(within(form).queryByLabelText(/^Pago inicial/)).toBeNull();
    await user.selectOptions(within(form).getByLabelText(STATE_LABEL), 'CREDIT');
    await user.selectOptions(within(form).getByLabelText(/^Método de Pago/), 'CASH');
    expect(within(form).getByLabelText(/^Pago inicial/).getAttribute('step')).toBe('1000');
    await user.type(within(form).getByLabelText(/^Pago inicial/), '10000');
    await user.selectOptions(within(form).getByLabelText(/^Método del pago inicial/), 'NEQUI');
    await user.click(within(form).getByRole('button', { name: 'Crear Venta' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /sales')[0]?.body).toEqual({
        customerId: 'c-1',
        method: 'CASH',
        description: '',
        adjustmentMinor: -500_000,
        items: [{ productId: 'p-1', quantity: 2, state: 'CREDIT' }],
        firstPayment: { amountMinor: 1_000_000, method: 'NEQUI' },
      }),
    );
    expect(await screen.findByText('¡Venta creada exitosamente!')).toBeDefined();
  });

  test('el estado va antes del método, que solo es obligatorio si algo se paga de contado', async () => {
    api = fakeApi({ ...base, 'POST /sales': () => created({ ...OWED, method: null }, null, 0) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    const state = within(form).getByLabelText(STATE_LABEL);
    const method = () => within(form).getByLabelText(/^Método de Pago/);
    expect(state.compareDocumentPosition(method()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((method() as HTMLSelectElement).required).toBe(true);

    await pickCustomerAndProduct(user, form);
    await user.selectOptions(state, 'CREDIT');
    expect((method() as HTMLSelectElement).required).toBe(false);
    expect(within(form).getByText('Opcional: nada se paga de contado.')).toBeDefined();

    // Combinado con un producto pagado vuelve a exigirlo
    await user.selectOptions(state, 'COMBINED');
    expect((method() as HTMLSelectElement).required).toBe(false);
    await user.selectOptions(within(form).getByLabelText('Estado de Blusa roja'), 'PAID');
    expect((method() as HTMLSelectElement).required).toBe(true);
    await user.selectOptions(within(form).getByLabelText('Estado de Blusa roja'), 'SEPARATE');

    await user.click(within(form).getByRole('button', { name: 'Crear Venta' }));
    await waitFor(() =>
      expect(api!.callsTo('POST /sales')[0]?.body).toMatchObject({
        method: null,
        items: [{ productId: 'p-1', quantity: 1, state: 'SEPARATE' }],
        firstPayment: null,
      }),
    );
  });

  test('la lista de productos se pliega y se quitan con la x gris', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    await pickCustomerAndProduct(user, form);

    // Abierta por defecto, mostrando los productos
    const toggle = within(form).getByRole('button', { name: /^Lista de productos \(1\)/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toContain('Ocultar');
    expect(within(form).getByLabelText('Cantidad de Blusa roja')).toBeDefined();
    const remove = within(form).getByRole('button', { name: 'Quitar Blusa roja' });
    expect(remove.className).toContain('text-gray-500');
    expect(remove.className).not.toContain('text-red');

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('Mostrar');
    expect(within(form).queryByLabelText('Cantidad de Blusa roja')).toBeNull();
    await user.click(toggle);
    expect(within(form).getByLabelText('Cantidad de Blusa roja')).toBeDefined();
    await user.click(within(form).getByRole('button', { name: 'Quitar Blusa roja' }));
    expect(within(form).queryByRole('button', { name: /^Lista de productos/ })).toBeNull();
    expect(within(form).getByText('Selecciona productos')).toBeDefined();
  });

  test('el selector de productos no confirma vacío ni anida su formulario', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    await user.click(within(form).getByRole('button', { name: 'Seleccionar productos' }));
    const products = dialogNamed('Seleccionar Productos');
    const confirm = within(products).getByRole('button', { name: 'Confirmar (0)' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.closest('form')!.parentElement!.closest('form')).toBeNull();

    await user.click(await within(products).findByRole('checkbox', { name: 'Seleccionar Blusa roja' }));
    expect((within(products).getByRole('button', { name: 'Confirmar (1)' }) as HTMLButtonElement).disabled).toBe(false);
  });

  test('una venta pagada no manda pago inicial', async () => {
    api = fakeApi({ ...base, 'POST /sales': () => created(PAID, null, 0) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    await pickCustomerAndProduct(user, form);
    await user.selectOptions(within(form).getByLabelText(/^Método de Pago/), 'CASH');
    await user.click(within(form).getByRole('button', { name: 'Crear Venta' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /sales')[0]?.body).toMatchObject({
        items: [{ productId: 'p-1', quantity: 1, state: 'PAID' }],
        firstPayment: null,
      }),
    );
  });

  test('avisa cuando lo fiado se suma a la compra abierta', async () => {
    api = fakeApi({ ...base, 'POST /sales': () => created(OWED, 's-2', 1) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Venta');
    await pickCustomerAndProduct(user, form);
    await user.selectOptions(within(form).getByLabelText(STATE_LABEL), 'SEPARATE');
    await user.selectOptions(within(form).getByLabelText(/^Método de Pago/), 'CASH');
    await user.click(within(form).getByRole('button', { name: 'Crear Venta' }));

    expect(await screen.findByText('1 producto(s) fiado(s) se agregaron a la compra abierta del 1 jul 2026.')).toBeDefined();
  });

  test('editar carga los productos vendidos y los manda con su id', async () => {
    api = fakeApi({ ...base, 'PATCH /sales/s-1': () => dataResponse(PAID) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: `Editar venta ${formatMoney(10_000_000, 'COP')} - Ana Pérez` }));
    const form = dialogNamed('Edición Venta');
    const quantity = await within(form).findByLabelText('Cantidad de Blusa roja');
    expect((quantity as HTMLInputElement).value).toBe('2');
    // El precio de lo vendido no cambia con la promoción de hoy
    expect(within(form).getByLabelText(/^Monto/).textContent).toBe(formatMoney(10_000_000, 'COP'));
    expect(within(form).queryByRole('button', { name: 'Seleccionar cliente' })).toBeNull();

    await user.selectOptions(within(form).getByLabelText(STATE_LABEL), 'COMBINED');
    await user.selectOptions(within(form).getByLabelText('Estado de Blusa roja'), 'SEPARATE');
    await user.click(within(form).getByRole('button', { name: 'Guardar Cambios' }));

    await waitFor(() =>
      expect(api!.callsTo('PATCH /sales/s-1')[0]?.body).toEqual({
        method: 'CASH',
        description: '',
        adjustmentMinor: 0,
        items: [{ id: 'd-1', productId: 'p-1', quantity: 2, state: 'SEPARATE' }],
      }),
    );
    expect(await screen.findByText('¡Venta actualizada exitosamente!')).toBeDefined();
  });

  test('detalles muestran productos, abonos y permiten agregar una nota', async () => {
    api = fakeApi({ ...base, 'POST /sales/s-2/notes': () => dataResponse({ ...OWED_VIEW, description: 'Pasa el viernes' }) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    // Clic en la fila: abre los detalles, no selecciona
    await user.click(await screen.findByText('Luis Gómez'));
    const details = dialogNamed('Detalles de la Venta');
    expect(screen.queryByText('1 seleccionados')).toBeNull();
    expect(await within(details).findByText('Blusa roja')).toBeDefined();
    const payment = within(details).getByText('2 jul 2026').closest('tr')!;
    expect(within(payment).getByText(formatMoney(1_000_000, 'COP'))).toBeDefined();
    expect(within(details).getByText('Saldo pendiente').parentElement!.textContent).toContain(formatMoney(4_000_000, 'COP'));

    await user.type(within(details).getByLabelText('Nueva nota'), 'Pasa el viernes');
    await user.click(within(details).getByRole('button', { name: 'Agregar nota' }));

    await waitFor(() => expect(api!.callsTo('POST /sales/s-2/notes')[0]?.body).toEqual({ description: 'Pasa el viernes' }));
    expect(await screen.findByText('Nota agregada exitosamente.')).toBeDefined();
  });

  test('eliminar una venta con abonos avisa que se borran', async () => {
    api = fakeApi({ ...base, 'DELETE /sales/s-2': noContent });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('button', { name: `Eliminar venta ${formatMoney(5_000_000, 'COP')} - Luis Gómez` }));
    const dialog = dialogNamed('Eliminación Venta');
    expect(within(dialog).getByRole('note').textContent).toContain('Se eliminarán los pagos asociados');
  });

  test('borrado masivo avisa de los pagos y descarga', async () => {
    api = fakeApi({ ...base, 'DELETE /sales/bulk': () => dataResponse({ deleted: 2 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/sales');

    await user.click(await screen.findByRole('checkbox', { name: 'Seleccionar fila s-1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila s-2' }));
    expect(screen.queryByRole('button', { name: 'Editar selección' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Eliminar selección' }));
    const dialog = dialogNamed('Eliminación masiva');
    expect(within(dialog).getByRole('note').textContent).toContain('Se eliminarán los pagos asociados');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar 2 registros' }));

    expect(await screen.findByText('2 ventas eliminadas.')).toBeDefined();
  });
});
