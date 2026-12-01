import { describe, expect, test } from 'bun:test';
import { act, render, screen } from '@testing-library/react';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { useUrlTableSearch } from '@/hooks/use-url-table-search';
import { tableSearchRoute, type TableSearch } from '@/lib/table-search';

let update: (next: Partial<TableSearch>) => void = () => {};

function Probe() {
  const [state, setState] = useUrlTableSearch();
  update = setState;
  return <pre data-testid="state">{JSON.stringify(state)}</pre>;
}

function renderAt(url: string) {
  const root = createRootRoute({ component: Outlet });
  const list = createRoute({ getParentRoute: () => root, path: '/list', ...tableSearchRoute, component: Probe });
  const history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter({ routeTree: root.addChildren([list]), history });
  render(<RouterProvider router={router} />);
  return { router, history };
}

const shown = async () => JSON.parse((await screen.findByTestId('state')).textContent ?? '{}');

describe('useUrlTableSearch', () => {
  test('lee el estado de la URL con los valores por defecto', async () => {
    renderAt('/list?page=3&search=ana');

    expect(await shown()).toEqual({ page: 3, pageSize: 10, search: 'ana', dir: 'asc' });
  });

  test('escribe los cambios en la URL y omite los valores por defecto', async () => {
    const { history } = renderAt('/list?page=3');
    await shown();

    await act(() => update({ page: 1, sort: 'name', dir: 'desc' }));

    expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({ sort: 'name', dir: 'desc' });
    expect(await shown()).toEqual({ page: 1, pageSize: 10, search: '', sort: 'name', dir: 'desc' });
  });

  test('cambiar de página agrega una entrada al historial; buscar la reemplaza', async () => {
    const { history } = renderAt('/list');
    await shown();
    const start = history.length;

    await act(() => update({ page: 2 }));
    expect(history.length).toBe(start + 1);

    await act(() => update({ search: 'ana', page: 1 }));
    expect(history.length).toBe(start + 1);
  });
});
