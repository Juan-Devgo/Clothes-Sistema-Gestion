import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { apiError, dataResponse, fakeApi, noContent, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const AXM = { id: 'loc-1', name: 'AXM', label: 'Armenia, Quindío', description: null };

const TEXTILES = {
  id: 'sup-1',
  name: 'Textiles del Valle',
  phone: '+573001234567',
  email: null,
  offeredProducts: 'Telas y botones',
  locationId: 'loc-1',
  location: { id: 'loc-1', name: 'AXM', label: 'Armenia, Quindío' },
  ordersCount: 3,
  createdAt: '2026-07-01T15:00:00.000Z',
};

function suppliersBackend(rows = [TEXTILES]) {
  return fakeApi({
    ...signedIn,
    'GET /suppliers': () => page(rows),
    'GET /locations': () => dataResponse([AXM]),
  });
}

const dialog = () => screen.getByRole('dialog');

describe('proveedores', () => {
  test('lista los proveedores con su ubicación y pedidos', async () => {
    api = suppliersBackend();
    renderApp('/control-panel/suppliers');

    expect(await screen.findByRole('heading', { name: 'Registros de Proveedores' })).toBeDefined();
    const row = (await screen.findByText('Textiles del Valle')).closest('tr')!;
    expect(within(row).getByText('Armenia, Quindío')).toBeDefined();
    expect(within(row).getByText('-')).toBeDefined();
    expect(within(row).getByText('3')).toBeDefined();
    expect(api.callsTo('GET /suppliers')[0]?.query).toEqual({ page: '1', pageSize: '10' });
  });

  test('sin proveedores muestra el aviso y el botón de crear', async () => {
    api = suppliersBackend([]);
    renderApp('/control-panel/suppliers');

    expect(await screen.findByText('No hay proveedores registrados.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Crear Nuevo' })).toBeDefined();
  });

  test('buscar manda el texto y los campos al backend y queda en la URL', async () => {
    api = suppliersBackend();
    const user = userEvent.setup();
    const { router } = renderApp('/control-panel/suppliers');

    await user.type(await screen.findByPlaceholderText('Buscar'), 'telas');

    await waitFor(() =>
      expect(api!.callsTo('GET /suppliers').at(-1)?.query).toMatchObject({
        search: 'telas',
        fields: 'name,offeredProducts,location',
      }),
    );
    expect(router.state.location.search).toMatchObject({ search: 'telas' });
  });

  test('crea un proveedor, avisa y recarga la lista', async () => {
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page([TEXTILES]),
      'GET /locations': () => dataResponse([AXM]),
      'POST /suppliers': () => dataResponse({ ...TEXTILES, id: 'sup-2', name: 'Hilos SAS' }, 201),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    expect(within(dialog()).getByRole('heading', { name: 'Nuevo Proveedor' })).toBeDefined();
    await user.type(screen.getByLabelText(/^Nombre/), 'Hilos SAS');
    await user.type(screen.getByLabelText('Teléfono'), '+573009998877');
    await user.type(screen.getByLabelText(/^Productos que ofrece/), 'Hilos');
    await user.selectOptions(screen.getByLabelText('Ubicación'), 'loc-1');
    await user.click(screen.getByRole('button', { name: 'Crear Proveedor' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.callsTo('POST /suppliers')[0]?.body).toEqual({
      name: 'Hilos SAS',
      phone: '+573009998877',
      email: '',
      offeredProducts: 'Hilos',
      locationId: 'loc-1',
    });
    expect(await screen.findByText('¡Proveedor creado exitosamente!')).toBeDefined();
    await waitFor(() => expect(api!.callsTo('GET /suppliers')).toHaveLength(2));
  });

  test('los errores de validación salen bajo cada campo y el modal sigue abierto', async () => {
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page([TEXTILES]),
      'GET /locations': () => dataResponse([AXM]),
      'POST /suppliers': () =>
        apiError(422, 'VALIDATION', 'Datos no válidos.', {
          phone: ['El teléfono debe estar en formato E.164 (ej: +573001234567)'],
        }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    await user.type(screen.getByLabelText('Teléfono'), '300');
    await user.click(screen.getByRole('button', { name: 'Crear Proveedor' }));

    expect(await screen.findByText('El teléfono debe estar en formato E.164 (ej: +573001234567)')).toBeDefined();
    expect(screen.getByLabelText('Teléfono').getAttribute('aria-invalid')).toBe('true');
    expect(dialog()).toBeDefined();
  });

  test('crea una ubicación desde el selector y queda elegida', async () => {
    const VALLE = { id: 'loc-2', name: 'CLO', label: 'Cali, Valle', description: null };
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page([TEXTILES]),
      'GET /locations': () => dataResponse([AXM]),
      'POST /locations': () => dataResponse(VALLE, 201),
      'POST /suppliers': () => dataResponse(TEXTILES, 201),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    await screen.findByRole('option', { name: 'AXM - Armenia, Quindío' });
    await user.selectOptions(screen.getByLabelText('Ubicación'), '+ Crear nueva ubicación');
    expect(await screen.findByRole('heading', { name: 'Nueva Ubicación' })).toBeDefined();
    await user.type(screen.getByLabelText(/^Código de la ciudad/), 'clo');
    await user.type(screen.getByLabelText(/^Ciudad y departamento/), 'Cali, Valle');
    await user.click(screen.getByRole('button', { name: 'Crear Ubicación' }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Nueva Ubicación' })).toBeNull());
    expect(api.callsTo('POST /locations')[0]?.body).toEqual({ name: 'clo', label: 'Cali, Valle', description: '' });
    expect((screen.getByLabelText('Ubicación') as HTMLSelectElement).value).toBe('loc-2');
    // El formulario de la ubicación está dentro del del proveedor: no debe enviarlo
    expect(api!.callsTo('POST /suppliers')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Nuevo Proveedor' })).toBeDefined();
  });

  test('Escape en la ubicación cierra solo ese modal', async () => {
    api = suppliersBackend();
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    await screen.findByRole('option', { name: 'AXM - Armenia, Quindío' });
    await user.selectOptions(screen.getByLabelText('Ubicación'), '+ Crear nueva ubicación');
    await screen.findByRole('heading', { name: 'Nueva Ubicación' });
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('heading', { name: 'Nueva Ubicación' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Nuevo Proveedor' })).toBeDefined();
  });

  test('edita con los datos cargados y manda PATCH', async () => {
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page([TEXTILES]),
      'GET /locations': () => dataResponse([AXM]),
      'PATCH /suppliers/sup-1': () => dataResponse({ ...TEXTILES, name: 'Textiles SAS' }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Editar proveedor Textiles del Valle' }));
    expect(within(dialog()).getByRole('heading', { name: 'Edición Proveedor' })).toBeDefined();
    const name = screen.getByLabelText(/^Nombre/) as HTMLInputElement;
    expect(name.value).toBe('Textiles del Valle');
    await user.clear(name);
    await user.type(name, 'Textiles SAS');
    await user.click(screen.getByRole('button', { name: 'Guardar Cambios' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.callsTo('PATCH /suppliers/sup-1')[0]?.body).toMatchObject({ name: 'Textiles SAS', locationId: 'loc-1' });
    expect(await screen.findByText('¡Proveedor actualizado exitosamente!')).toBeDefined();
  });

  test('elimina tras confirmar y avisa qué pasa con sus insumos', async () => {
    let rows = [TEXTILES];
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page(rows),
      'DELETE /suppliers/sup-1': () => {
        rows = [];
        return noContent();
      },
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers');

    await user.click(await screen.findByRole('button', { name: 'Eliminar proveedor Textiles del Valle' }));
    expect(within(dialog()).getByText('Sus insumos quedarán sin proveedor.')).toBeDefined();
    await user.click(within(dialog()).getByRole('button', { name: 'Eliminar' }));

    expect(await screen.findByText('No hay proveedores registrados.')).toBeDefined();
    expect(screen.getByText('¡Proveedor eliminado exitosamente!')).toBeDefined();
  });

  test('un error al eliminar se avisa y el modal sigue abierto', async () => {
    const errors: string[] = [];
    api = fakeApi({
      ...signedIn,
      'GET /suppliers': () => page([TEXTILES]),
      'DELETE /suppliers/sup-1': () => apiError(404, 'NOT_FOUND', 'Proveedor no encontrado.'),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/suppliers', { notifyError: (message) => errors.push(message) });

    await user.click(await screen.findByRole('button', { name: 'Eliminar proveedor Textiles del Valle' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Eliminar' }));

    await waitFor(() => expect(errors).toEqual(['Proveedor no encontrado.']));
    expect(dialog()).toBeDefined();
  });
});
