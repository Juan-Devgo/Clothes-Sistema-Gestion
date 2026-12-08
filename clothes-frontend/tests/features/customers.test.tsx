import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { CUSTOMERS_EXCEL } from '@/features/customers/api';
import { buildWorkbook } from '@/lib/excel';
import { formatMoney } from '@/lib/format';
import { apiError, dataResponse, fakeApi, noContent, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;
const restorers: (() => void)[] = [];

afterEach(() => {
  api?.restore();
  api = undefined;
  restorers.splice(0).forEach((restore) => restore());
  toast.remove();
});

/** Las descargas no salen del navegador de prueba */
function stubDownloads() {
  const create = spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
  const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  restorers.push(() => {
    create.mockRestore();
    revoke.mockRestore();
  });
  return create;
}

const customer = (id: string, firstName: string, lastName: string, state = 'FREE') => ({
  id,
  firstName,
  lastName,
  phone: '+573001112233',
  email: `${firstName.toLowerCase()}@example.com`,
  birthdate: '1990-03-15',
  tastes: null,
  account: { id: `acc-${id}`, state },
  createdAt: '2026-07-01T15:00:00.000Z',
});

const ANA = customer('c-1', 'Ana', 'Pérez', 'CREDIT');
const BETO = customer('c-2', 'Beto', 'Ruiz');

const base = { ...signedIn, 'GET /customers': () => page([ANA, BETO]) };
const dialogNamed = (name: string) => screen.getByRole('dialog', { name });

async function excelFile(rows: Record<string, unknown>[]) {
  const blob = await buildWorkbook(CUSTOMERS_EXCEL, rows as never[]);
  return new File([await blob.arrayBuffer()], 'clientes.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

const ROWS = [
  { firstName: 'Carla', lastName: 'Díaz', phone: '+573005556677', birthdate: '1995-01-02', email: null, tastes: null },
  { firstName: 'Dani', lastName: 'Gómez', phone: '3001', birthdate: null, email: null, tastes: 'Jeans' },
];

async function openUploadWith(user: ReturnType<typeof userEvent.setup>, rows = ROWS) {
  await user.click(await screen.findByRole('button', { name: 'Subir Datos' }));
  const dialog = dialogNamed('Subir datos');
  await user.upload(within(dialog).getByLabelText('Archivo de datos'), await excelFile(rows));
  await within(dialog).findByText('2 registros listos para cargar.');
  return dialog;
}

describe('clientes', () => {
  test('lista con estado de cuenta y cumpleaños', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/customers');

    const row = (await screen.findByText('Pérez')).closest('tr')!;
    expect(within(row).getByText('Crédito').closest('td')!.className).toContain('text-center');
    expect(within(row).getByText('15 de marzo')).toBeDefined();
    expect(within(row).getByRole('button', { name: 'Ver cuenta de Ana Pérez' })).toBeDefined();
  });

  test('un cliente sin cuenta muestra un guion en el estado', async () => {
    api = fakeApi({ ...base, 'GET /customers': () => page([{ ...BETO, account: null }]) });
    renderApp('/control-panel/customers');

    const row = (await screen.findByText('Ruiz')).closest('tr')!;
    expect(within(row).getByText('-').closest('td')!.className).toContain('text-center');
    expect(within(row).queryByText('Sin estado')).toBeNull();
  });

  test('crea un cliente', async () => {
    api = fakeApi({ ...base, 'POST /customers': () => dataResponse(BETO, 201) });
    const user = userEvent.setup();
    renderApp('/control-panel/customers');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nuevo Cliente');
    await user.type(within(form).getByLabelText(/^Nombre/), 'Beto');
    await user.type(within(form).getByLabelText(/^Apellido/), 'Ruiz');
    await user.type(within(form).getByLabelText(/^Teléfono/), '+573001112233');
    await user.type(within(form).getByLabelText(/^Gustos/), 'Camisas');
    await user.click(within(form).getByRole('button', { name: 'Crear Cliente' }));

    await waitFor(() =>
      expect(api!.callsTo('POST /customers')[0]?.body).toEqual({
        firstName: 'Beto',
        lastName: 'Ruiz',
        phone: '+573001112233',
        email: '',
        birthdate: '',
        tastes: 'Camisas',
      }),
    );
    expect(await screen.findByText('¡Cliente creado exitosamente!')).toBeDefined();
  });

  test('no se borra un cliente con ventas: se avisa y el diálogo sigue abierto', async () => {
    const errors: string[] = [];
    api = fakeApi({
      ...base,
      'DELETE /customers/c-1': () => apiError(409, 'CONFLICT', 'No se puede eliminar un cliente con ventas.'),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/customers', { notifyError: (message) => errors.push(message) });

    await user.click(await screen.findByRole('button', { name: 'Eliminar cliente Ana Pérez' }));
    const dialog = dialogNamed('Eliminación Cliente');
    expect(within(dialog).getByRole('note').textContent).toBe('También se eliminará su cuenta.');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(errors).toEqual(['No se puede eliminar un cliente con ventas.']));
    expect(dialogNamed('Eliminación Cliente')).toBeDefined();
  });

  test('edición masiva con el texto de la app anterior', async () => {
    api = fakeApi({ ...base, 'PATCH /customers/bulk': () => dataResponse({ updated: 2 }) });
    const user = userEvent.setup();
    renderApp('/control-panel/customers');

    await user.click(await screen.findByRole('checkbox', { name: 'Seleccionar fila c-1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila c-2' }));
    await user.click(screen.getByRole('button', { name: 'Editar selección' }));
    const form = dialogNamed('Edición masiva (2 registros)');
    await user.click(within(form).getAllByRole('checkbox', { name: 'Cambiar' })[5]!);
    await user.type(within(form).getByLabelText(/^Gustos/), 'Vestidos');
    await user.click(within(form).getByRole('button', { name: 'Guardar en 2 registros' }));

    await waitFor(() =>
      expect(api!.callsTo('PATCH /customers/bulk')[0]?.body).toEqual({ ids: ['c-1', 'c-2'], changes: { tastes: 'Vestidos' } }),
    );
    expect(await screen.findByText('2 clientes actualizados.')).toBeDefined();
  });

  describe('carga desde Excel', () => {
    test('revisa el archivo y agrega las filas', async () => {
      api = fakeApi({ ...base, 'POST /customers/import': () => dataResponse({ created: 2, deleted: 0 }, 201) });
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openUploadWith(user);
      expect(within(dialog).getByText('Carla')).toBeDefined();
      expect(within(dialog).getByText('Jeans')).toBeDefined();
      await user.click(within(dialog).getByRole('button', { name: 'Agregar' }));

      expect(await within(dialog).findByText('Carga completada')).toBeDefined();
      expect(within(dialog).getByText('Se crearon 2 clientes.')).toBeDefined();
      expect(api.callsTo('POST /customers/import')[0]?.body).toEqual({ rows: ROWS, mode: 'append' });
      await user.click(within(dialog).getByText('Cerrar'));
      await waitFor(() => expect(api!.callsTo('GET /customers').length).toBeGreaterThan(1));
    });

    test('marca las filas con error y permite omitirlas', async () => {
      let call = 0;
      api = fakeApi({
        ...base,
        'POST /customers/import': () =>
          ++call === 1
            ? apiError(422, 'VALIDATION', 'Hay filas con errores.', { 'rows.1.phone': ['El teléfono no es válido'] })
            : dataResponse({ created: 1, deleted: 0 }, 201),
      });
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openUploadWith(user);
      await user.click(within(dialog).getByRole('button', { name: 'Agregar' }));

      const cell = await within(dialog).findByTitle('El teléfono no es válido');
      expect(cell.textContent).toBe('3001');
      expect(within(dialog).getByText('1 filas con errores. Corrija el archivo u omítalas.')).toBeDefined();
      await user.click(within(dialog).getByRole('button', { name: 'Omitir 1 filas con errores' }));
      expect(within(dialog).getByText('1 registros listos para cargar.')).toBeDefined();
      await user.click(within(dialog).getByRole('button', { name: 'Agregar' }));

      expect(await within(dialog).findByText('Se crearon 1 clientes.')).toBeDefined();
      expect(api.callsTo('POST /customers/import')[1]?.body).toEqual({ rows: [ROWS[0]], mode: 'append' });
    });

    test('reemplazar todo pide confirmación con el total actual', async () => {
      api = fakeApi({ ...base, 'POST /customers/import': () => dataResponse({ created: 2, deleted: 2 }, 201) });
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openUploadWith(user);
      await user.click(within(dialog).getByRole('button', { name: 'Reemplazar Todo' }));
      expect(within(dialog).getByText(/Se eliminarán los 2 clientes actuales/)).toBeDefined();
      await user.click(within(dialog).getByRole('button', { name: 'Sí, reemplazar' }));

      expect(await within(dialog).findByText('Se crearon 2 clientes y se eliminaron 2.')).toBeDefined();
      expect(api.callsTo('POST /customers/import')[0]?.body).toEqual({ rows: ROWS, mode: 'replace', confirm: 2 });
    });

    test('descarga la plantilla vacía', async () => {
      const createUrl = stubDownloads();
      api = fakeApi(base);
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      await user.click(await screen.findByRole('button', { name: 'Subir Datos' }));
      await user.click(within(dialogNamed('Subir datos')).getByRole('button', { name: 'Descargar Plantilla' }));
      await waitFor(() => expect(createUrl).toHaveBeenCalledTimes(1));
    });
  });

  describe('cuenta', () => {
    const ACCOUNT = {
      id: 'acc-c-1',
      customerId: 'c-1',
      state: 'CREDIT',
      currency: 'COP',
      balance: 5_000_000,
      totalCharged: 12_000_000,
      totalPaid: 7_000_000,
      available: 0,
      overpaid: 0,
      buckets: [],
    };
    const event = (id: string, name: string) => ({
      id,
      name,
      description: `Descripción ${name}`,
      validFrom: '2026-11-27',
      validTo: '2026-11-30',
      customersCount: 1,
      productsCount: 0,
      createdAt: '2026-07-01T15:00:00.000Z',
    });
    const withAccount = {
      ...base,
      'GET /customers/c-1/account': () => dataResponse(ACCOUNT),
      'GET /customers/c-1/events': () => dataResponse([event('ev-1', 'Black Friday')]),
    };

    async function openAccount(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Ver cuenta de Ana Pérez' }));
      return dialogNamed('Cuenta de Ana Pérez');
    }

    test('muestra la deuda, los totales y los eventos', async () => {
      api = fakeApi(withAccount);
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openAccount(user);
      expect(await within(dialog).findByText(`Debe ${formatMoney(5_000_000, 'COP')}`)).toBeDefined();
      expect(within(dialog).getByText(formatMoney(12_000_000, 'COP'))).toBeDefined();
      await user.click(within(dialog).getByRole('tab', { name: 'Eventos' }));
      expect(await within(dialog).findByText('Black Friday')).toBeDefined();
    });

    test('clic en la fila abre la cuenta; el checkbox es el que selecciona', async () => {
      api = fakeApi(withAccount);
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      await user.click(await screen.findByText('Pérez'));
      expect(dialogNamed('Cuenta de Ana Pérez')).toBeDefined();
      expect(screen.queryByText('1 seleccionados')).toBeNull();
      await user.click(within(dialogNamed('Cuenta de Ana Pérez')).getByRole('button', { name: 'Cerrar' }));

      await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila c-1' }));
      expect(screen.getByText('1 seleccionados')).toBeDefined();
      expect(screen.queryByRole('dialog', { name: 'Cuenta de Ana Pérez' })).toBeNull();
    });

    test('desvincula un evento', async () => {
      api = fakeApi({ ...withAccount, 'DELETE /customers/c-1/events/ev-1': noContent });
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openAccount(user);
      await user.click(within(dialog).getByRole('tab', { name: 'Eventos' }));
      await user.click(await within(dialog).findByRole('button', { name: 'Desvincular a Ana Pérez de Black Friday' }));
      const confirm = dialogNamed('Desvincular Evento');
      await user.click(within(confirm).getByRole('button', { name: 'Desvincular' }));

      expect(await screen.findByText('Evento desvinculado exitosamente.')).toBeDefined();
      expect(api.callsTo('DELETE /customers/c-1/events/ev-1')).toHaveLength(1);
    });

    test('vincula eventos desde el selector', async () => {
      api = fakeApi({
        ...withAccount,
        'GET /events': () => page([event('ev-1', 'Black Friday'), event('ev-2', 'Navidad')]),
        'POST /customers/c-1/events': () => dataResponse({ linked: 1 }, 201),
      });
      const user = userEvent.setup();
      renderApp('/control-panel/customers');

      const dialog = await openAccount(user);
      await user.click(within(dialog).getByRole('tab', { name: 'Eventos' }));
      await user.click(await within(dialog).findByRole('button', { name: 'Vincular eventos' }));
      const picker = dialogNamed('Seleccionar Eventos');
      const linked = (await within(picker).findByRole('checkbox', { name: 'Seleccionar Black Friday' })) as HTMLInputElement;
      expect(linked.disabled).toBe(true);
      await user.click(within(picker).getByRole('checkbox', { name: 'Seleccionar Navidad' }));
      expect(within(picker).getByText('1 seleccionado(s):')).toBeDefined();
      await user.click(within(picker).getByRole('button', { name: 'Vincular 1 eventos' }));

      await waitFor(() => expect(api!.callsTo('POST /customers/c-1/events')[0]?.body).toEqual({ eventIds: ['ev-2'] }));
      expect(await screen.findByText('1 evento(s) vinculado(s) exitosamente.')).toBeDefined();
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Seleccionar Eventos' })).toBeNull());
    });
  });
});
