import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { formatMoney } from '@/lib/format';
import { dataResponse, fakeApi, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const promo = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  description: `Descripción de ${name}`,
  discountType: 'percentage',
  discountValue: 25,
  validFrom: '2020-01-01',
  validTo: '2099-12-31',
  productIds: [],
  productsCount: 0,
  createdAt: '2026-07-01T15:00:00.000Z',
  ...extra,
});

const VIGENTE = promo('pr-1', 'Temporada', { productIds: ['p-1'], productsCount: 1 });
const EXPIRADA = promo('pr-2', 'Verano', { discountType: 'fixed', discountValue: 2_000_000, validTo: '2020-02-01' });
const PROGRAMADA = promo('pr-3', 'Navidad', { validFrom: '2099-01-01' });

const option = (id: string, name: string, category: string | null) => ({
  id,
  name,
  priceMinor: 5_000_000,
  currency: 'COP',
  stock: 3,
  state: 'STOCK',
  categoryCode: category,
  subcategoryCode: null,
  createdAt: '2026-07-01T15:00:00.000Z',
  updatedAt: '2026-07-01T15:00:00.000Z',
  pricing: { basePrice: 5_000_000, finalPrice: 5_000_000, discount: 0, promo: null, hasDiscount: false, currency: 'COP' },
});

const OPTIONS = [option('p-1', 'Blusa roja', 'CLOTHES'), option('p-2', 'Pantalón', 'CLOTHES'), option('p-3', 'Botas', 'SHOES')];

const base = {
  ...signedIn,
  'GET /promos': () => page([VIGENTE, EXPIRADA, PROGRAMADA]),
  'GET /products/options': () => dataResponse(OPTIONS),
  'GET /products/categories': () =>
    dataResponse([
      { code: 'CLOTHES', label: 'Ropa', description: '' },
      { code: 'SHOES', label: 'Zapatos', description: '' },
    ]),
};
const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('promociones', () => {
  test('lista con descuento, vigencia y estado', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/promos');

    const vigente = await rowOf('Temporada');
    expect(within(vigente).getByText('25%')).toBeDefined();
    expect(within(vigente).getByText('Vigente')).toBeDefined();
    const expirada = await rowOf('Verano');
    expect(within(expirada).getByText(formatMoney(2_000_000, 'COP'))).toBeDefined();
    expect(within(expirada).getByText('Expirada')).toBeDefined();
    expect(within(await rowOf('Navidad')).getByText('Programada')).toBeDefined();
  });

  test('crea un porcentaje con productos elegidos en el selector', async () => {
    api = fakeApi({ ...base, 'POST /promos': () => dataResponse(VIGENTE, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/promos');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Promoción');
    await user.type(within(form).getByLabelText(/^Nombre/), 'Temporada');
    await user.type(within(form).getByLabelText(/^Porcentaje/), '25');
    await user.type(within(form).getByLabelText(/^Vigente desde/), '2099-01-01');
    await user.type(within(form).getByLabelText(/^Vigente hasta/), '2099-01-31');
    expect(within(form).getByText('Selecciona los productos de la promoción')).toBeDefined();
    await user.click(within(form).getByRole('button', { name: 'Seleccionar productos' }));

    const picker = dialogNamed('Productos de la Promoción');
    await user.click(await within(picker).findByRole('checkbox', { name: 'Seleccionar Blusa roja' }));
    await user.click(within(picker).getByRole('checkbox', { name: 'Seleccionar Pantalón' }));
    await user.click(within(picker).getByRole('button', { name: 'Confirmar (2)' }));
    expect(within(form).getByText('2 producto(s) · Ropa')).toBeDefined();
    await user.click(within(form).getByRole('button', { name: 'Crear Promoción' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /promos')[0]?.body).toEqual({
        name: 'Temporada',
        description: '',
        discountType: 'percentage',
        discountValue: 25,
        validFrom: '2099-01-01',
        validTo: '2099-01-31',
        productIds: ['p-1', 'p-2'],
      }),
    );
    expect(await screen.findByText('¡Promoción creada exitosamente!')).toBeDefined();
  });

  test('un monto fijo se manda en unidades mínimas', async () => {
    api = fakeApi({ ...base, 'POST /promos': () => dataResponse(EXPIRADA, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/promos');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nueva Promoción');
    await user.selectOptions(within(form).getByLabelText(/^Tipo de descuento/), 'fixed');
    expect(within(form).getByLabelText(/^Monto/).getAttribute('step')).toBe('1000');
    await user.type(within(form).getByLabelText(/^Monto/), '20000');
    await user.click(within(form).getByRole('button', { name: 'Crear Promoción' }));

    await waitFor(() => expect(api!.callsTo('POST /promos')[0]?.body).toMatchObject({ discountType: 'fixed', discountValue: 2_000_000 }));
  });

  test('editar muestra los productos guardados y se pueden quitar todos', async () => {
    api = fakeApi({ ...base, 'PATCH /promos/pr-1': () => dataResponse(VIGENTE) });
    const user = userEvent.setup();
    renderApp('/control-panel/promos');

    await user.click(await screen.findByRole('button', { name: 'Editar promoción Temporada' }));
    const form = dialogNamed('Edición Promoción');
    expect(await within(form).findByText('1 producto(s) · Ropa')).toBeDefined();
    await user.click(within(form).getByRole('button', { name: 'Seleccionar productos' }));
    const picker = dialogNamed('Productos de la Promoción');
    const blusa = (await within(picker).findByRole('checkbox', { name: 'Seleccionar Blusa roja' })) as HTMLInputElement;
    expect(blusa.checked).toBe(true);
    await user.click(blusa);
    await user.click(within(picker).getByRole('button', { name: 'Confirmar (0)' }));
    await user.click(within(form).getByRole('button', { name: 'Guardar Cambios' }));

    await waitFor(() => expect(api!.callsTo('PATCH /promos/pr-1')[0]?.body).toMatchObject({ productIds: [] }));
    expect(await screen.findByText('¡Promoción actualizada exitosamente!')).toBeDefined();
  });

  test('borrado masivo con el mensaje en femenino', async () => {
    api = fakeApi({ ...base, 'DELETE /promos/bulk': () => dataResponse({ deleted: 2 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/promos');

    await user.click(await screen.findByRole('checkbox', { name: 'Seleccionar fila pr-1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila pr-2' }));
    await user.click(screen.getByRole('button', { name: 'Eliminar selección' }));
    await user.click(within(dialogNamed('Eliminación masiva')).getByRole('button', { name: 'Eliminar 2 registros' }));

    expect(await screen.findByText('2 promociones eliminadas.')).toBeDefined();
  });
});
