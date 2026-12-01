import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { dataResponse, fakeApi, noContent, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const STATES = [
  { code: 'STOCK', label: 'En stock', description: null },
  { code: 'NO_STOCK', label: 'Sin stock', description: null },
];

const ETIQUETAS = {
  id: 'sp-1',
  name: 'Etiquetas',
  stock: 40,
  state: 'STOCK',
  supplierId: 'sup-1',
  supplier: { id: 'sup-1', name: 'Textiles del Valle' },
  ordersCount: 2,
  createdAt: '2026-07-01T15:00:00.000Z',
};

const ORDER = { id: 'o-1', supplyId: 'sp-1', quantity: 12, createdAt: '2026-06-20T15:00:00.000Z' };

const base = {
  ...signedIn,
  'GET /supplies': () => page([ETIQUETAS]),
  'GET /supplies/states': () => dataResponse(STATES),
  'GET /suppliers/options': () => dataResponse([{ id: 'sup-1', name: 'Textiles del Valle' }]),
  'GET /supplies/sp-1/orders': () => dataResponse([ORDER]),
};

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });

describe('insumos', () => {
  test('lista con la etiqueta del estado, el proveedor y los pedidos', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/supplies');

    const row = (await screen.findByText('Etiquetas')).closest('tr')!;
    expect(await within(row).findByText('En stock')).toBeDefined();
    expect(within(row).getByText('Textiles del Valle')).toBeDefined();
    expect(within(row).getByText('40')).toBeDefined();
  });

  test('crea un insumo con stock numérico, estado y proveedor', async () => {
    api = fakeApi({ ...base, 'POST /supplies': () => dataResponse({ ...ETIQUETAS, id: 'sp-2' }, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nuevo Insumo');
    await user.type(within(form).getByLabelText(/^Nombre/), 'Botones');
    await user.type(within(form).getByLabelText(/^Stock/), '15');
    await within(form).findByRole('option', { name: 'Sin stock' });
    await user.selectOptions(within(form).getByLabelText(/^Estado/), 'NO_STOCK');
    await within(form).findByRole('option', { name: 'Textiles del Valle' });
    await user.selectOptions(within(form).getByLabelText('Proveedor'), 'sup-1');
    await user.click(within(form).getByRole('button', { name: 'Crear Insumo' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /supplies')[0]?.body).toEqual({ name: 'Botones', stock: 15, state: 'NO_STOCK', supplierId: 'sup-1' }),
    );
    expect(await screen.findByText('¡Insumo creado exitosamente!')).toBeDefined();
  });

  test('editar carga el estado y el proveedor actuales', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Editar insumo Etiquetas' }));
    const form = dialogNamed('Edición Insumo');
    await within(form).findByRole('option', { name: 'En stock' });
    await within(form).findByRole('option', { name: 'Textiles del Valle' });

    expect((within(form).getByLabelText(/^Estado/) as HTMLSelectElement).value).toBe('STOCK');
    expect((within(form).getByLabelText('Proveedor') as HTMLSelectElement).value).toBe('sup-1');
    expect((within(form).getByLabelText(/^Stock/) as HTMLInputElement).value).toBe('40');
  });

  test('eliminar avisa que se borran sus pedidos', async () => {
    api = fakeApi({ ...base, 'DELETE /supplies/sp-1': () => noContent() });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Eliminar insumo Etiquetas' }));
    expect(within(dialogNamed('Eliminación Insumo')).getByText('También se eliminarán sus 2 pedidos.')).toBeDefined();
  });

  test('registra un pedido desde la fila y refresca los conteos', async () => {
    api = fakeApi({ ...base, 'GET /suppliers': () => page([]), 'POST /supplies/sp-1/orders': () => dataResponse(ORDER, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Registrar pedido del insumo Etiquetas' }));
    const form = dialogNamed('Registrar Pedido');
    expect(within(form).getByText('Etiquetas')).toBeDefined();
    await user.type(within(form).getByLabelText(/^Unidades del pedido/), '12');
    await user.click(within(form).getByRole('button', { name: 'Registrar Pedido' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.callsTo('POST /supplies/sp-1/orders')[0]?.body).toEqual({ quantity: 12 });
    expect(await screen.findByText('¡Pedido registrado exitosamente!')).toBeDefined();
    await waitFor(() => expect(api!.callsTo('GET /supplies')).toHaveLength(2));
  });

  test('cantidad vacía no se manda: la API responde campo requerido', async () => {
    api = fakeApi({ ...base, 'POST /supplies/sp-1/orders': () => Response.json({ error: { code: 'VALIDATION', message: 'x', fieldErrors: { quantity: ['Campo requerido'] } } }, { status: 422 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Registrar pedido del insumo Etiquetas' }));
    await user.click(within(dialogNamed('Registrar Pedido')).getByRole('button', { name: 'Registrar Pedido' }));

    expect(await screen.findByText('Campo requerido')).toBeDefined();
    expect(api.callsTo('POST /supplies/sp-1/orders')[0]?.body).toEqual({});
  });

  test('pedidos: lista, edita y elimina dentro del modal', async () => {
    let orders = [ORDER];
    api = fakeApi({
      ...base,
      'GET /supplies/sp-1/orders': () => dataResponse(orders),
      'PATCH /supplies/sp-1/orders/o-1': () => dataResponse({ ...ORDER, quantity: 20 }),
      'DELETE /supplies/sp-1/orders/o-1': () => {
        orders = [];
        return noContent();
      },
    });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Ver pedidos del insumo Etiquetas' }));
    const list = dialogNamed('Pedidos de Etiquetas');
    expect(await within(list).findByText('20 jun 2026')).toBeDefined();

    await user.click(within(list).getByRole('button', { name: 'Editar pedido de 12 unidades' }));
    const quantity = within(dialogNamed('Edición Pedido')).getByLabelText(/^Unidades del pedido/);
    await user.clear(quantity);
    await user.type(quantity, '20');
    await user.click(within(dialogNamed('Edición Pedido')).getByRole('button', { name: 'Guardar Cambios' }));
    await waitFor(() => expect(api!.callsTo('PATCH /supplies/sp-1/orders/o-1')[0]?.body).toEqual({ quantity: 20 }));

    await user.click(await within(list).findByRole('button', { name: 'Eliminar pedido de 12 unidades' }));
    await user.click(within(dialogNamed('Eliminar Pedido')).getByRole('button', { name: 'Eliminar' }));
    expect(await within(list).findByText('No hay pedidos registrados para este insumo.')).toBeDefined();
  });

  test('crea un pedido desde el modal de pedidos', async () => {
    api = fakeApi({ ...base, 'POST /supplies/sp-1/orders': () => dataResponse(ORDER, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/supplies');

    await user.click(await screen.findByRole('button', { name: 'Ver pedidos del insumo Etiquetas' }));
    await user.click(within(dialogNamed('Pedidos de Etiquetas')).getByRole('button', { name: 'Crear Nuevo' }));
    await user.type(within(dialogNamed('Nuevo Pedido')).getByLabelText(/^Unidades del pedido/), '5');
    await user.click(within(dialogNamed('Nuevo Pedido')).getByRole('button', { name: 'Registrar Pedido' }));

    await waitFor(() => expect(api!.callsTo('POST /supplies/sp-1/orders')[0]?.body).toEqual({ quantity: 5 }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo Pedido' })).toBeNull());
    expect(dialogNamed('Pedidos de Etiquetas')).toBeDefined();
  });
});
