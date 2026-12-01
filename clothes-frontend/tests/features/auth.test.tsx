import { afterEach, describe, expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { USER, apiError, fakeApi, noContent, signedIn, signedOut } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;

afterEach(() => {
  api?.restore();
  api = undefined;
  toast.remove();
});

const field = (label: string) => screen.getByLabelText(label, { selector: 'input' });

async function typeCode(code: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Dígito 1 del código'), code);
}

describe('guard de sesión', () => {
  test('sin sesión el panel redirige a /login y recuerda a dónde iba', async () => {
    api = fakeApi(signedOut);
    const { router } = renderApp('/control-panel/sales');

    expect(await screen.findByRole('heading', { name: 'Iniciar Sesión' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toEqual({ from: '/control-panel/sales' });
  });

  test('con sesión, /login lleva al panel', async () => {
    api = fakeApi(signedIn);
    const { router } = renderApp('/login');

    expect(await screen.findByRole('heading', { name: 'Panel de Control' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/control-panel');
  });
});

describe('login', () => {
  test('entra con correo y contraseña y vuelve a la página que pidió', async () => {
    let loggedIn = false;
    api = fakeApi({
      'GET /auth/me': () => (loggedIn ? signedIn['GET /auth/me']() : signedOut['GET /auth/me']()),
      'POST /auth/login': () => {
        loggedIn = true;
        return Response.json({ data: USER });
      },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/login?from=%2Fcontrol-panel%2Fsales');

    await user.type(await screen.findByLabelText('Correo Electrónico'), 'ana@example.com');
    await user.type(field('Contraseña'), 'secreta-123');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByRole('heading', { name: 'Registros de Ventas' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/control-panel/sales');
    expect(api.callsTo('POST /auth/login')[0]?.body).toEqual({ email: 'ana@example.com', password: 'secreta-123' });
  });

  test('un "from" que sale del sitio se ignora', async () => {
    api = fakeApi({ ...signedOut, 'POST /auth/login': () => Response.json({ data: USER }) });
    const user = userEvent.setup();
    const { router } = renderApp('/login?from=%2F%2Fevil.example.com');

    await user.type(await screen.findByLabelText('Correo Electrónico'), 'ana@example.com');
    await user.type(field('Contraseña'), 'secreta-123');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/control-panel'));
  });

  test('credenciales incorrectas muestran el mensaje y no navegan', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/login': () => apiError(401, 'UNAUTHORIZED', 'Correo o contraseña incorrectos.'),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/login');

    await user.type(await screen.findByLabelText('Correo Electrónico'), 'ana@example.com');
    await user.type(field('Contraseña'), 'equivocada');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Correo o contraseña incorrectos.');
    expect(router.state.location.pathname).toBe('/login');
  });

  test('los errores por campo salen bajo cada campo', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/login': () =>
        apiError(422, 'VALIDATION', 'Error de validación.', {
          password: ['La contraseña debe tener al menos 8 caracteres'],
        }),
    });
    const user = userEvent.setup();
    renderApp('/login');

    await user.type(await screen.findByLabelText('Correo Electrónico'), 'ana@example.com');
    await user.type(field('Contraseña'), 'corta');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByText('La contraseña debe tener al menos 8 caracteres')).toBeDefined();
  });

  test('enlaza a registro y a recuperar contraseña', async () => {
    api = fakeApi(signedOut);
    renderApp('/login');

    expect((await screen.findByRole('link', { name: 'Regístrate' })).getAttribute('href')).toBe('/register');
    expect(screen.getByRole('link', { name: 'Reestablecer Contraseña' }).getAttribute('href')).toBe('/reset-password');
  });
});

describe('registro', () => {
  async function fillRegistration() {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Nombre Completo'), 'Ana María López');
    await user.type(field('Correo Electrónico'), 'ana@example.com');
    await user.type(field('Contraseña'), 'secreta-123');
    await user.type(field('Confirmar Contraseña'), 'secreta-123');
    await user.click(screen.getByRole('button', { name: 'Registrarse' }));
  }

  test('pide el código que recibió el administrador y al verificarlo lleva al login', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/register': () => Response.json({ data: { email: 'ana@example.com' } }, { status: 202 }),
      'POST /auth/register/verify': () => Response.json({ data: USER }, { status: 201 }),
    });
    const { router } = renderApp('/register');

    await fillRegistration();
    expect(await screen.findByRole('heading', { name: 'Ingresa el Código que te Compartieron' })).toBeDefined();
    await typeCode('4821');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Verificar Cuenta' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar Sesión' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/login');
    expect(await screen.findByText('Cuenta creada. Ya puedes iniciar sesión.')).toBeDefined();
    expect(api.callsTo('POST /auth/register')[0]?.body).toEqual({
      username: 'Ana María López',
      email: 'ana@example.com',
      password: 'secreta-123',
      passwordConfirm: 'secreta-123',
    });
    expect(api.callsTo('POST /auth/register/verify')[0]?.body).toEqual({ email: 'ana@example.com', code: '4821' });
  });

  test('un correo ya registrado muestra el aviso y no avanza', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/register': () =>
apiError(409, 'CONFLICT', 'El correo electrónico ya está registrado.'),
    });
    renderApp('/register');

    await fillRegistration();

    expect((await screen.findByRole('alert')).textContent).toBe('El correo electrónico ya está registrado.');
    expect(screen.queryByRole('heading', { name: 'Ingresa el Código que te Compartieron' })).toBeNull();
  });

  test('un código inválido se muestra y permite reintentar', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/register': () => Response.json({ data: { email: 'ana@example.com' } }, { status: 202 }),
      'POST /auth/register/verify': () =>
        apiError(422, 'VALIDATION', 'Error de validación.', { code: ['Código inválido o expirado.'] }),
    });
    renderApp('/register');

    await fillRegistration();
    await typeCode('0000');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Verificar Cuenta' }));

    expect(await screen.findByText('Código inválido o expirado.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Verificar Cuenta' })).toBeDefined();
  });
});

describe('recuperar contraseña', () => {
  test('correo, código y nueva contraseña; termina en el login', async () => {
    api = fakeApi({
      ...signedOut,
      'POST /auth/password/forgot': () => Response.json({ data: { email: 'ana@example.com' } }, { status: 202 }),
      'POST /auth/password/verify-code': () => Response.json({ data: { valid: true } }),
      'POST /auth/password/reset': noContent,
    });
    const user = userEvent.setup();
    const { router } = renderApp('/reset-password');

    await user.type(await screen.findByLabelText('Correo Electrónico'), 'ana@example.com');
    await user.click(screen.getByRole('button', { name: 'Enviar Código' }));

    expect(await screen.findByRole('heading', { name: 'Ingresa el Código que Recibiste' })).toBeDefined();
    await typeCode('1234');
    await user.click(screen.getByRole('button', { name: 'Verificar Código' }));

    expect(await screen.findByRole('heading', { name: 'Cambia tu Contraseña' })).toBeDefined();
    await user.type(field('Nueva Contraseña'), 'nueva-clave-1');
    await user.type(field('Confirmar Contraseña'), 'nueva-clave-1');
    await user.click(screen.getByRole('button', { name: 'Cambiar Contraseña' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar Sesión' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/login');
    expect(await screen.findByText('Contraseña actualizada. Inicia sesión con la nueva.')).toBeDefined();
    expect(api.callsTo('POST /auth/password/verify-code')[0]?.body).toEqual({ email: 'ana@example.com', code: '1234' });
    expect(api.callsTo('POST /auth/password/reset')[0]?.body).toEqual({
      email: 'ana@example.com',
      code: '1234',
      newPassword: 'nueva-clave-1',
      newPasswordConfirm: 'nueva-clave-1',
    });
  });
});

describe('sesión en el panel', () => {
  test('la barra muestra el usuario y "Cerrar Sesión" lleva al login', async () => {
    let loggedIn = true;
    api = fakeApi({
      'GET /auth/me': () => (loggedIn ? signedIn['GET /auth/me']() : signedOut['GET /auth/me']()),
      'POST /auth/logout': () => {
        loggedIn = false;
        return noContent();
      },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/control-panel');

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(within(nav).getByText('Ana María López')).toBeDefined();
    await user.click(within(nav).getByRole('button', { name: 'Cuenta de Ana María López' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cerrar Sesión' }));

    expect(await screen.findByRole('heading', { name: 'Iniciar Sesión' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/login');
    expect(api.callsTo('POST /auth/logout')).toHaveLength(1);
  });

  test('cambiar la contraseña desde el panel', async () => {
    api = fakeApi({ ...signedIn, 'POST /auth/password/change': noContent });
    const user = userEvent.setup();
    renderApp('/control-panel/change-password');

    await user.type(await screen.findByLabelText('Contraseña Actual'), 'actual-123');
    await user.type(field('Nueva Contraseña'), 'nueva-clave-1');
    await user.type(field('Confirmar Contraseña'), 'nueva-clave-1');
    await user.click(screen.getByRole('button', { name: 'Cambiar Contraseña' }));

    expect(await screen.findByText('Contraseña actualizada.')).toBeDefined();
    expect(api.callsTo('POST /auth/password/change')[0]?.body).toEqual({
      currentPassword: 'actual-123',
      password: 'nueva-clave-1',
      passwordConfirm: 'nueva-clave-1',
    });
    expect((field('Contraseña Actual') as HTMLInputElement).value).toBe('');
  });

  test('una contraseña actual incorrecta se marca en su campo', async () => {
    api = fakeApi({
      ...signedIn,
      'POST /auth/password/change': () =>
        apiError(422, 'VALIDATION', 'Error de validación.', {
          currentPassword: ['La contraseña actual es incorrecta.'],
        }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/change-password');

    await user.type(await screen.findByLabelText('Contraseña Actual'), 'equivocada');
    await user.type(field('Nueva Contraseña'), 'nueva-clave-1');
    await user.type(field('Confirmar Contraseña'), 'nueva-clave-1');
    await user.click(screen.getByRole('button', { name: 'Cambiar Contraseña' }));

    expect(await screen.findByText('La contraseña actual es incorrecta.')).toBeDefined();
  });
});
