import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatMoney } from '@/lib/format';
import { apiError, dataResponse, fakeApi, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
});

const COP = (minor: number) => formatMoney(minor, 'COP');
const labeled = (code: string, label: string, count: number) => ({ code, label, count });

function dashboard(params: { range?: string; stockLowThreshold?: number } = {}, extra: Record<string, unknown> = {}) {
  return {
    params: { range: params.range ?? 'month', currency: 'COP', stockLowThreshold: params.stockLowThreshold ?? 5 },
    availableCurrencies: ['COP'],
    kpis: {
      revenueMinor: { current: 30_000_000, previous: 20_000_000 },
      pendingBalanceMinor: 7_500_000,
      activeCustomers: 12,
      stockUnits: 340,
      activePromos: 2,
      activeEvents: 1,
    },
    sales: {
      trend: [
        { bucket: '2026-11-29', revenueMinor: 10_000_000, count: 2 },
        { bucket: '2026-11-30', revenueMinor: 20_000_000, count: 3 },
      ],
      topProducts: [{ id: 'p-1', name: 'Blusa roja', quantity: 4, revenueMinor: 16_000_000, category: 'Blusas' }],
      byMethod: [{ code: 'CASH', label: 'Efectivo', revenueMinor: 30_000_000 }],
      byState: [labeled('PAID', 'Pagado', 4), labeled('CREDIT', 'Crédito', 1)],
      todayRevenueMinor: 20_000_000,
      weekRevenueMinor: 30_000_000,
      monthRevenueMinor: 30_000_000,
      avgTicketMinor: 6_000_000,
      totalCount: 5,
    },
    customers: {
      total: 12,
      newInRange: 3,
      withOpenAccount: 2,
      withEvents: 4,
      ageDistribution: [
        { label: '<18', count: 0 },
        { label: '18-25', count: 5 },
      ],
      upcomingBirthdays: [{ id: 'c-1', fullName: 'Ana Pérez', birthdate: '1990-11-30', age: 36 }],
    },
    products: {
      total: 20,
      inventoryValueMinor: 900_000_000,
      byCategory: [{ label: 'Blusas', count: 8 }],
      byState: [labeled('AVAILABLE', 'Disponible', 18)],
      outOfStockCount: 1,
      lowStock: [{ id: 'p-9', name: 'Falda negra', stock: 0, category: null }],
    },
    accounts: {
      totalDebtMinor: 7_500_000,
      paymentsInRangeMinor: 4_000_000,
      paymentsCount: 3,
      productsInAccount: 6,
      productsSold: 9,
      byState: [labeled('FREE', 'Libre', 10), labeled('CREDIT', 'Crédito', 2)],
    },
    promos: {
      active: 2,
      expired: 1,
      upcoming: 1,
      productsCovered: 5,
      avgDiscountPercentage: 15,
      avgDiscountFixedMinor: 1_000_000,
      upcomingList: [{ id: 'pr-1', name: 'Black Friday', validFrom: '2026-11-27', validTo: '2026-12-01' }],
    },
    events: { active: 1, upcoming: 0, customersInvited: 7, productsLinked: 3, upcomingList: [] },
    suppliers: {
      total: 3,
      topByOrders: [{ id: 'sp-1', name: 'Textiles SAS', ordersCount: 6 }],
      suppliesByState: [labeled('AVAILABLE', 'Disponible', 4)],
      lowStockSupplies: 1,
      totalSupplies: 5,
    },
    ...extra,
  };
}

/** Responde con lo que pidió la URL, como el backend */
const echo = (extra: Record<string, unknown> = {}) => ({
  ...signedIn,
  'GET /dashboard': ({ query }: { query: Record<string, string> }) =>
    dataResponse(dashboard({ range: query.range, stockLowThreshold: Number(query.stockLow ?? 5) }, extra)),
});

const lastQuery = () => api!.callsTo('GET /dashboard').at(-1)!.query;
const dashboardCalls = () => api!.callsTo('GET /dashboard').length;

/** El panel no se pide solo: hay que pulsar el botón */
async function calculate(user = userEvent.setup()) {
  await user.click(await screen.findByRole('button', { name: 'Calcular indicadores' }));
}

describe('panel de control', () => {
  test('al abrir no pide nada hasta pulsar el botón', async () => {
    api = fakeApi(echo());
    renderApp('/control-panel');

    expect(await screen.findByRole('heading', { name: 'Panel de Control' })).toBeDefined();
    // Un solo botón, en el centro del panel vacío
    expect(screen.getAllByRole('button', { name: 'Calcular indicadores' })).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Vista general' })).toBeNull();
    expect(dashboardCalls()).toBe(0);
  });

  test('muestra los indicadores del último mes por defecto', async () => {
    api = fakeApi(echo());
    renderApp('/control-panel');

    expect(await screen.findByRole('heading', { name: 'Panel de Control' })).toBeDefined();
    await calculate();
    const general = await screen.findByRole('region', { name: 'Vista general' });
    expect(within(general).getByText(COP(30_000_000))).toBeDefined();
    // Sube 50 % frente al periodo anterior: con texto, no solo color
    expect(within(general).getByText('+50,0 %')).toBeDefined();
    expect(within(general).getByText(COP(7_500_000))).toBeDefined();
    expect(lastQuery()).toEqual({ range: 'month', currency: 'COP', stockLow: '5' });

    // La tendencia también se lee como tabla
    const trend = within(general).getByRole('table', { name: 'Tendencia de ventas — Último mes' });
    expect(within(trend).getByText('30 nov')).toBeDefined();
    expect(within(trend).getByText(COP(20_000_000))).toBeDefined();

    expect(within(general).getByText('Blusa roja')).toBeDefined();
    expect(within(general).getByText('Falda negra')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Clientes' }).textContent).toContain('Ana Pérez');
    expect(screen.getByRole('region', { name: 'Promociones' }).textContent).toContain('Black Friday');
    expect(screen.getByRole('region', { name: 'Eventos' }).textContent).toContain('Sin eventos vigentes ni próximos.');
  });

  test('el rango y el umbral viven en la URL y se aplican al volver a calcular', async () => {
    api = fakeApi(echo());
    const user = userEvent.setup();
    const { router } = renderApp('/control-panel');
    await calculate(user);
    await screen.findByRole('region', { name: 'Vista general' });

    // Cambiar el filtro no pide nada: quedan las cifras anteriores con un aviso
    await user.selectOptions(screen.getByLabelText('Rango'), 'year');
    expect(router.state.location.search).toMatchObject({ range: 'year' });
    expect(await screen.findByRole('status')).toBeDefined();
    expect(screen.getByRole('status').textContent).toContain('último mes');
    expect(screen.getByRole('table', { name: 'Tendencia de ventas — Último mes' })).toBeDefined();
    expect(dashboardCalls()).toBe(1);

    await calculate(user);
    await waitFor(() => expect(lastQuery().range).toBe('year'));
    expect(await screen.findByRole('table', { name: 'Tendencia de ventas — Último año' })).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();

    const threshold = screen.getByLabelText('Umbral stock bajo');
    await user.clear(threshold);
    await user.type(threshold, '3{Enter}');
    expect(dashboardCalls()).toBe(2);
    await calculate(user);
    await waitFor(() => expect(lastQuery().stockLow).toBe('3'));
    expect(await screen.findByText('Stock bajo (≤ 3)')).toBeDefined();

    // Volver a filtros ya calculados usa la caché: no pide de nuevo
    await user.selectOptions(screen.getByLabelText('Rango'), 'month');
    await user.clear(threshold);
    await user.type(threshold, '5{Enter}');
    expect(await screen.findByRole('table', { name: 'Tendencia de ventas — Último mes' })).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
    expect(dashboardCalls()).toBe(3);

    // Un valor inválido no se manda: vuelve al vigente
    await user.clear(threshold);
    await user.type(threshold, '-2');
    await user.tab();
    expect((threshold as HTMLInputElement).value).toBe('5');
  });

  test('abre con los parámetros de la URL', async () => {
    api = fakeApi(echo());
    renderApp('/control-panel?range=week&stockLow=8');
    await calculate();
    expect(await screen.findByText('Stock bajo (≤ 8)')).toBeDefined();
    expect(lastQuery()).toEqual({ range: 'week', currency: 'COP', stockLow: '8' });
  });

  test('el detalle de cada barra aparece al pasar el mouse', async () => {
    api = fakeApi(echo());
    const user = userEvent.setup();
    renderApp('/control-panel');
    await calculate(user);
    const general = await screen.findByRole('region', { name: 'Vista general' });

    await user.hover(within(general).getByTestId('trend-bar-2026-11-30'));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('30 nov');
    expect(tooltip.textContent).toContain(COP(20_000_000));
    expect(tooltip.textContent).toContain('3 ventas');
  });

  test('sin datos en el rango lo dice en cada tarjeta', async () => {
    const empty = {
      // El backend manda las cubetas aunque estén vacías
      sales: { ...dashboard().sales, trend: [{ bucket: '2026-11-30', revenueMinor: 0, count: 0 }], topProducts: [], byMethod: [], byState: [] },
      products: { ...dashboard().products, lowStock: [] },
    };
    api = fakeApi(echo(empty));
    renderApp('/control-panel');
    await calculate();
    const general = await screen.findByRole('region', { name: 'Vista general' });
    expect(within(general).getByText('Sin ingresos en el rango.')).toBeDefined();
    expect(within(general).getByText('Sin ventas en el rango.')).toBeDefined();
    expect(within(general).getByText('Todo el inventario está por encima del umbral.')).toBeDefined();
  });

  test('si el panel falla deja reintentar', async () => {
    let fail = true;
    api = fakeApi({
      ...signedIn,
      'GET /dashboard': () => (fail ? apiError(422, 'VALIDATION_ERROR', 'Rango no válido.') : dataResponse(dashboard())),
    });
    const user = userEvent.setup();
    renderApp('/control-panel');
    await calculate(user);

    expect(await screen.findByText('Rango no válido.')).toBeDefined();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: 'Vista general' })).toBeDefined();
  });
});
