import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { productsExcel } from '@/features/products/api';
import { formatMoney } from '@/lib/format';
import { dataResponse, fakeApi, page, signedIn } from '../support/fake-api';
import { renderApp } from '../support/render-app';

let api: ReturnType<typeof fakeApi> | undefined;
const restorers: (() => void)[] = [];

afterEach(() => {
  api?.restore();
  api = undefined;
  restorers.splice(0).forEach((restore) => restore());
  toast.remove();
});

function stubObjectUrls() {
  const create = spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:preview');
  const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  restorers.push(() => {
    create.mockRestore();
    revoke.mockRestore();
  });
}

const CATEGORIES = [
  { code: 'CLOTHES', label: 'Ropa', description: 'Productos de ropa.' },
  { code: 'SHOES', label: 'Zapatos', description: 'Productos de zapatos.' },
];
const SUBCATEGORIES = [
  { code: 'BLOUSE', categoryCode: 'CLOTHES', label: 'Blusa' },
  { code: 'PANTS', categoryCode: 'CLOTHES', label: 'Pantalón' },
  { code: 'BOOTS', categoryCode: 'SHOES', label: 'Botas' },
];

const product = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  description: `Descripción de ${name}`,
  priceMinor: 5_000_000,
  currency: 'COP',
  stock: 3,
  state: 'STOCK',
  categoryCode: 'CLOTHES',
  subcategoryCode: 'BLOUSE',
  category: { code: 'CLOTHES', label: 'Ropa' },
  subcategory: { code: 'BLOUSE', label: 'Blusa' },
  photoUrl: null,
  promosCount: 0,
  createdAt: '2026-07-01T15:00:00.000Z',
  ...extra,
});

const BLUSA = product('p-1', 'Blusa roja', { photoUrl: '/api/products/p-1/photo', promosCount: 2 });
const BOTAS = product('p-2', 'Botas', {
  state: 'RETIRED',
  categoryCode: 'SHOES',
  subcategoryCode: 'BOOTS',
  category: { code: 'SHOES', label: 'Zapatos' },
  subcategory: { code: 'BOOTS', label: 'Botas' },
});

const base = {
  ...signedIn,
  'GET /products': () => page([BLUSA, BOTAS]),
  'GET /products/categories': () => dataResponse(CATEGORIES),
  'GET /products/subcategories': () => dataResponse(SUBCATEGORIES),
};
const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const png = (bytes = 10) => new File([new Uint8Array(bytes)], 'foto.png', { type: 'image/png' });

describe('productos', () => {
  test('lista con precio, categoría, estado y el interruptor de retiro', async () => {
    api = fakeApi(base);
    renderApp('/control-panel/products');

    const row = (await screen.findByText('Blusa roja')).closest('tr')!;
    expect(within(row).getByText(formatMoney(5_000_000, 'COP'))).toBeDefined();
    // Enumeraciones centradas, como en ventas
    expect(within(row).getByText('Ropa').closest('td')!.className).toContain('text-center');
    expect(within(row).getByText('Blusa').closest('td')!.className).toContain('text-center');
    expect(within(row).getByText('Con Stock').closest('td')!.className).toContain('text-center');
    expect(within(row).getByRole('switch', { name: 'Desactivar Blusa roja' }).getAttribute('aria-checked')).toBe('true');
    const retired = screen.getByRole('switch', { name: 'Activar Botas' }).closest('tr')!;
    expect(within(retired).getByRole('switch', { name: 'Activar Botas' }).getAttribute('aria-checked')).toBe('false');
  });

  test('crea con precio en pesos, subcategorías de la categoría y foto', async () => {
    stubObjectUrls();
    const created = product('p-9', 'Pantalón azul');
    api = fakeApi({
      ...base,
      'POST /products': () => dataResponse(created, 201),
      'PUT /products/p-9/photo': () => dataResponse({ ...created, photoUrl: '/api/products/p-9/photo' }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nuevo Producto');
    await user.type(within(form).getByLabelText(/^Nombre/), 'Pantalón azul');
    expect(within(form).getByLabelText(/^Precio/).getAttribute('step')).toBe('1000');
    await user.type(within(form).getByLabelText(/^Precio/), '50000');
    await user.type(within(form).getByLabelText(/^Stock/), '3');
    const subcategory = within(form).getByLabelText(/^Subcategoría/) as HTMLSelectElement;
    expect(subcategory.disabled).toBe(true);
    await user.selectOptions(within(form).getByLabelText(/^Categoría/), 'CLOTHES');
    expect(within(subcategory).queryByRole('option', { name: 'Botas' })).toBeNull();
    await user.selectOptions(subcategory, 'PANTS');
    await user.upload(within(form).getByLabelText('Foto del producto'), png());
    expect(within(form).getByAltText('Vista previa')).toBeDefined();
    await user.click(within(form).getByRole('button', { name: 'Crear Producto' }));

    await waitFor(() => expect(api!.callsTo('PUT /products/p-9/photo')).toHaveLength(1));
    expect(api.callsTo('POST /products')[0]?.body).toEqual({
      name: 'Pantalón azul',
      priceMinor: 5_000_000,
      stock: 3,
      description: '',
      categoryCode: 'CLOTHES',
      subcategoryCode: 'PANTS',
    });
    expect(api.callsTo('PUT /products/p-9/photo')[0]?.body).toBeInstanceOf(Blob);
    expect(await screen.findByText('¡Producto creado exitosamente!')).toBeDefined();
  });

  test('una foto de más de 4MB se rechaza sin llamar a la API', async () => {
    stubObjectUrls();
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('button', { name: 'Crear Nuevo' }));
    const form = dialogNamed('Nuevo Producto');
    await user.upload(within(form).getByLabelText('Foto del producto'), png(4 * 1024 * 1024 + 1));
    expect(within(form).getByText('La imagen no debe superar los 4MB')).toBeDefined();
    expect(within(form).queryByAltText('Vista previa')).toBeNull();
  });

  test('editar y quitar la foto', async () => {
    api = fakeApi({
      ...base,
      'PATCH /products/p-1': () => dataResponse(BLUSA),
      'DELETE /products/p-1/photo': () => dataResponse({ ...BLUSA, photoUrl: null }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('button', { name: 'Editar producto Blusa roja' }));
    const form = dialogNamed('Edición Producto');
    expect((within(form).getByLabelText(/^Precio/) as HTMLInputElement).value).toBe('50000');
    expect((within(form).getByLabelText(/^Subcategoría/) as HTMLSelectElement).value).toBe('BLOUSE');
    expect(within(form).getByAltText('Blusa roja').getAttribute('src')).toBe('/api/products/p-1/photo');
    await user.click(within(form).getByRole('button', { name: 'Quitar foto' }));
    await user.click(within(form).getByRole('button', { name: 'Guardar Cambios' }));

    await waitFor(() => expect(api!.callsTo('DELETE /products/p-1/photo')).toHaveLength(1));
    expect(await screen.findByText('¡Producto actualizado exitosamente!')).toBeDefined();
  });

  test('retirar y reactivar con los mensajes de la app anterior', async () => {
    api = fakeApi({
      ...base,
      'POST /products/p-1/retire': () => dataResponse({ ...BLUSA, state: 'RETIRED' }),
      'POST /products/p-2/reactivate': () => dataResponse({ ...BOTAS, state: 'STOCK' }),
    });
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('switch', { name: 'Desactivar Blusa roja' }));
    expect(await screen.findByText('Producto retirado exitosamente.')).toBeDefined();
    await user.click(screen.getByRole('switch', { name: 'Activar Botas' }));
    expect(await screen.findByText('Producto reactivado (En stock) exitosamente.')).toBeDefined();
  });

  test('detalles con foto y el aviso de promociones al eliminar', async () => {
    api = fakeApi(base);
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('button', { name: 'Ver detalles de Blusa roja' }));
    const details = dialogNamed('Detalles del Producto');
    expect(within(details).getByText('Descripción de Blusa roja')).toBeDefined();
    expect(within(details).getByAltText('Blusa roja').getAttribute('src')).toBe('/api/products/p-1/photo');
    await user.click(within(details).getByRole('button', { name: 'Cerrar' }));

    // Clic en la fila: abre los detalles, no selecciona
    await user.click(screen.getByText('Blusa roja'));
    expect(dialogNamed('Detalles del Producto')).toBeDefined();
    expect(screen.queryByText('1 seleccionados')).toBeNull();
    await user.click(within(dialogNamed('Detalles del Producto')).getByRole('button', { name: 'Cerrar' }));

    await user.click(screen.getByRole('button', { name: 'Eliminar producto Blusa roja' }));
    expect(within(dialogNamed('Eliminación Producto')).getByRole('note').textContent).toBe('Se quitará de sus 2 promociones.');
  });

  test('sin subcategoría muestra un guion en los detalles', async () => {
    api = fakeApi({ ...base, 'GET /products': () => page([{ ...BOTAS, subcategoryCode: null, subcategory: null }]) });
    const user = userEvent.setup();
    renderApp('/control-panel/products');

    await user.click(await screen.findByRole('button', { name: 'Ver detalles de Botas' }));
    const details = dialogNamed('Detalles del Producto');
    expect(within(details).getByText('-')).toBeDefined();
    expect(within(details).queryByText(/^Sin subcategoría/)).toBeNull();
  });

  test('Excel: categoría por nombre, precio en pesos y columnas de la plantilla vieja', () => {
    const spec = productsExcel(CATEGORIES, SUBCATEGORIES);
    expect(spec.columns.map((column) => column.header)).toEqual([
      'Nombre',
      'Stock',
      'Precio',
      'Moneda',
      'Categoría',
      'Subcategoría',
      'Descripción',
    ]);
    const parse = (header: string, value: unknown) => spec.columns.find((column) => column.header === header)!.parse!(value);
    expect(parse('Precio', 50000)).toBe(5_000_000);
    expect(parse('Precio', '5.55')).toBe(555);
    expect(parse('Stock', undefined)).toBeUndefined();
    expect(parse('Categoría', 'ropa')).toBe('CLOTHES');
    expect(parse('Categoría', 'Inventada')).toBe('Inventada');
    expect(spec.prepare!({ categoryCode: 'CLOTHES', subcategoryCode: 'Blusa' })).toEqual({
      categoryCode: 'CLOTHES',
      subcategoryCode: 'BLOUSE',
    });
    const value = (header: string) => spec.columns.find((column) => column.header === header)!.value!(BLUSA as never);
    expect(value('Precio')).toBe(50000);
    expect(value('Categoría')).toBe('Ropa');
    expect(value('Subcategoría')).toBe('Blusa');
  });
});
