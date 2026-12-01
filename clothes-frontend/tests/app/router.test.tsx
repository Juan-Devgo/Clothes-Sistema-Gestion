import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fakeApi, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi>;

// El panel pide sesión: aquí siempre hay una.
beforeEach(() => {
  api = fakeApi(signedIn);
});

afterEach(() => {
  api.restore();
});

const renderAt = (path: string) => renderApp(path).router;

describe('rutas', () => {
  test('"/" redirige al panel de control', async () => {
    const router = renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Panel de Control' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/control-panel');
  });

  test('el panel tiene la navegación de la app anterior y marca la página actual', async () => {
    renderAt('/control-panel/sales');
    const nav = await screen.findByRole('navigation', { name: 'Principal' });

    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent)
      .filter((text) => text !== '');
    expect(labels).toEqual(
      expect.arrayContaining(['Dashboard', 'Clientes', 'Productos', 'Ventas', 'Promociones', 'Eventos', 'Proveedores', 'Insumos']),
    );
    const current = within(nav).getAllByRole('link', { current: 'page' });
    expect(current.map((link) => link.textContent)).toContain('Ventas');
  });

  test('una ruta que no existe muestra 404 con enlace al panel', async () => {
    renderAt('/no-existe');

    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ir al panel de control' }).getAttribute('href')).toBe('/control-panel');
  });

  test('el menú móvil abre los enlaces y se cierra al elegir uno', async () => {
    const user = userEvent.setup();
    const router = renderAt('/control-panel');

    await user.click(await screen.findByRole('button', { name: 'Abrir menú de navegación' }));
    const menu = screen.getByRole('navigation', { name: 'Menú móvil' });
    await user.click(within(menu).getByRole('link', { name: 'Insumos' }));

    expect(screen.queryByRole('navigation', { name: 'Menú móvil' })).toBeNull();
    expect(router.state.location.pathname).toBe('/control-panel/supplies');
  });

  test('"Más" muestra los enlaces que no caben en la barra', async () => {
    const user = userEvent.setup();
    renderAt('/control-panel');

    await user.click(await screen.findByRole('button', { name: 'Más' }));

    expect(screen.getByRole('menu')).toBeDefined();
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Insumos' })).toBeDefined();
  });
});
