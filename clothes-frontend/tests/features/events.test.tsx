import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { dataResponse, fakeApi, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const event = (id: string, name: string, customersCount = 0) => ({
  id,
  name,
  description: `Descripción de ${name}`,
  validFrom: '2026-11-27',
  validTo: '2026-11-30',
  customersCount,
  productsCount: 0,
  createdAt: '2026-07-01T15:00:00.000Z',
});

const BLACK_FRIDAY = event('ev-1', 'Black Friday', 4);
const NAVIDAD = event('ev-2', 'Navidad');

const base = { ...signedIn, 'GET /events': () => page([BLACK_FRIDAY, NAVIDAD]) };
const dialogNamed = (name: string) => screen.getByRole('dialog', { name });

async function selectBoth(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('checkbox', { name: 'Seleccionar fila ev-1' }));
  await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila ev-2' }));
}

describe('eventos', () => {
  test('lista con fechas y participantes', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/events');

    const row = (await screen.findByText('Black Friday')).closest('tr')!;
    expect(within(row).getByText('27 nov 2026')).toBeDefined();
    expect(within(row).getByText('30 nov 2026')).toBeDefined();
    expect(within(row).getByText('4')).toBeDefined();
  });

  test('crea con las fechas del formulario', async () => {
    api = fakeApi({ ...base, 'POST /events': () => dataResponse(NAVIDAD, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nuevo Evento');
    await user.type(within(form).getByLabelText(/^Nombre/), 'Navidad');
    await user.type(within(form).getByLabelText(/^Descripción/), 'Fin de año');
    await user.type(within(form).getByLabelText(/^Fecha Inicio/), '2026-12-01');
    await user.type(within(form).getByLabelText(/^Fecha Fin/), '2026-12-24');
    await user.click(within(form).getByRole('button', { name: 'Crear Evento' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /events')[0]?.body).toEqual({
        name: 'Navidad',
        description: 'Fin de año',
        validFrom: '2026-12-01',
        validTo: '2026-12-24',
      }),
    );
    expect(await screen.findByText('Evento creado exitosamente.')).toBeDefined();
  });

  test('eliminar uno con participantes avisa de los vínculos', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await user.click(await screen.findByRole('button', { name: 'Eliminar evento Black Friday' }));
    expect(within(dialogNamed('Eliminación Evento')).getByRole('note').textContent).toBe(
      'Se eliminarán sus vínculos con clientes y productos.',
    );
  });

  test('edición masiva: solo manda los campos marcados', async () => {
    api = fakeApi({ ...base, 'PATCH /events/bulk': () => dataResponse({ updated: 2 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await selectBoth(user);
    expect(screen.getByText('2 seleccionados')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Editar selección' }));
    const form = dialogNamed('Edición masiva (2 registros)');
    const validTo = within(form).getByLabelText(/^Fecha Fin/) as HTMLInputElement;
    expect(validTo.disabled).toBe(true);

    const toggles = within(form).getAllByRole('checkbox', { name: 'Cambiar' });
    await user.click(toggles[3]!);
    expect(validTo.disabled).toBe(false);
    await user.type(validTo, '2026-12-31');
    await user.click(within(form).getByRole('button', { name: 'Guardar en 2 registros' }));

    await waitFor(() =>
      expect(api!.callsTo('PATCH /events/bulk')[0]?.body).toEqual({ ids: ['ev-1', 'ev-2'], changes: { validTo: '2026-12-31' } }),
    );
    expect(await screen.findByText('2 eventos actualizados.')).toBeDefined();
    await waitFor(() => expect(screen.queryByText('2 seleccionados')).toBeNull());
  });

  test('edición masiva sin campos marcados no llama a la API', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await selectBoth(user);
    await user.click(screen.getByRole('button', { name: 'Editar selección' }));
    await user.click(within(dialogNamed('Edición masiva (2 registros)')).getByRole('button', { name: 'Guardar en 2 registros' }));

    expect(await screen.findByText('No hay cambios para aplicar.')).toBeDefined();
    expect(api.callsTo('PATCH /events/bulk')).toHaveLength(0);
  });

  test('borrado masivo lista lo seleccionado y manda los ids', async () => {
    api = fakeApi({ ...base, 'DELETE /events/bulk': () => dataResponse({ deleted: 2 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await selectBoth(user);
    await user.click(screen.getByRole('button', { name: 'Eliminar selección' }));
    const dialog = dialogNamed('Eliminación masiva');
    expect(within(dialog).getByText('Registros seleccionados (2)')).toBeDefined();
    expect(within(dialog).getByText('Navidad')).toBeDefined();
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar 2 registros' }));

    await waitFor(() => expect(api!.callsTo('DELETE /events/bulk')[0]?.body).toEqual({ ids: ['ev-1', 'ev-2'] }));
    expect(await screen.findByText('2 eventos eliminados.')).toBeDefined();
  });

  test('descarga la selección a Excel', async () => {
    const createUrl = spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:eventos');
    const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    api = fakeApi({ ...base, 'GET /events/export': () => dataResponse([BLACK_FRIDAY]) });
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await user.click(await screen.findByRole('checkbox', { name: 'Seleccionar fila ev-1' }));
    await user.click(screen.getByRole('button', { name: 'Descargar selección' }));
    await user.click(within(dialogNamed('Descargar datos')).getByRole('button', { name: 'Descargar 1 registros' }));

    expect(await screen.findByText('1 registros descargados correctamente.')).toBeDefined();
    expect(api.callsTo('GET /events/export')[0]?.query).toEqual({ ids: 'ev-1' });
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect((createUrl.mock.calls[0]![0] as Blob).size).toBeGreaterThan(0);
    createUrl.mockRestore();
    revoke.mockRestore();
  });

  test('descargar todo pide el export sin ids y confirma con el total', async () => {
    const createUrl = spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:eventos');
    const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    api = fakeApi({ ...base, 'GET /events/export': () => dataResponse([BLACK_FRIDAY, NAVIDAD]) });
    const user = userEvent.setup();
    renderApp('/control-panel/events');

    await user.click(await screen.findByRole('button', { name: 'Descargar Datos' }));
    await user.click(within(dialogNamed('Descargar datos')).getByRole('button', { name: 'Descargar 2 registros' }));

    expect(await screen.findByText('2 registros descargados correctamente.')).toBeDefined();
    expect(api.callsTo('GET /events/export')[0]?.query).toEqual({});
    createUrl.mockRestore();
    revoke.mockRestore();
  });
});
