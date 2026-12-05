import { Profiler } from 'react';
import { describe, expect, mock, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, type SearchField } from '@/components/table/data-table';
import type { TableSearch } from '@/lib/table-search';

interface Person {
  id: string;
  name: string;
  phone: string;
  city: { label: string };
}

const people: Person[] = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i + 1}`,
  name: `Persona ${String(i + 1).padStart(2, '0')}`,
  phone: `300${i}`,
  city: { label: i % 2 === 0 ? 'Armenia' : 'Pereira' },
}));

const columns: ColumnDef<Person>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre' },
  { id: 'phone', accessorKey: 'phone', header: 'Teléfono', enableSorting: false, meta: { hideBelow: 'md' } },
  { id: 'city', accessorFn: (row) => row.city.label, header: 'Ciudad', enableSorting: false },
];

const searchFields: SearchField<Person>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'city', label: 'Ciudad' },
];

const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]!).queryAllByRole('row');
const firstCells = () => bodyRows().map((row) => within(row).getAllByRole('cell')[0]!.textContent);

describe('DataTable en modo local', () => {
  test('ordenar no re-renderiza en bucle (estado controlado estable)', async () => {
    const user = userEvent.setup();
    let commits = 0;
    render(
      <Profiler id="table" onRender={() => commits++}>
        <DataTable columns={columns} data={people} getRowId={(p) => p.id} selectable />
      </Profiler>,
    );

    await user.click(screen.getByRole('button', { name: /Nombre/ }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterSort = commits;
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getByRole('columnheader', { name: /Nombre/ }).getAttribute('aria-sort')).toBe('ascending');
    expect(commits).toBe(afterSort);
    expect(afterSort).toBeLessThan(20);
  });

  test('muestra encabezados y la primera página', () => {
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} />);

    expect(screen.getByRole('columnheader', { name: 'Nombre' })).toBeDefined();
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText('1-10 de 12')).toBeDefined();
  });

  test('sin datos muestra el mensaje vacío', () => {
    render(<DataTable columns={columns} data={[]} getRowId={(p) => p.id} />);

    expect(screen.getByText('No hay resultados en la búsqueda')).toBeDefined();
    expect(screen.getByText('0-0 de 0')).toBeDefined();
  });

  test('cargando sin datos muestra el esqueleto', () => {
    render(<DataTable columns={columns} data={[]} isLoading getRowId={(p) => p.id} />);

    expect(screen.getByRole('status', { name: 'Cargando...' })).toBeDefined();
    expect(screen.queryByText('No hay resultados en la búsqueda')).toBeNull();
  });

  test('pagina hacia adelante y hacia atrás', async () => {
    const user = userEvent.setup();
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} />);

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(firstCells()).toEqual(['Persona 11', 'Persona 12']);
    expect(screen.getByText('11-12 de 12')).toBeDefined();
    expect((screen.getByRole('button', { name: 'Página siguiente' }) as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Primera página' }));
    expect(screen.getByText('1-10 de 12')).toBeDefined();
  });

  test('cambia las filas por página', async () => {
    const user = userEvent.setup();
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} />);

    await user.selectOptions(screen.getByLabelText('Filas por página'), '15');

    expect(bodyRows()).toHaveLength(12);
  });

  test('ordena al pulsar el encabezado: ascendente, descendente', async () => {
    const user = userEvent.setup();
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} />);
    const header = screen.getByRole('columnheader', { name: /Nombre/ });

    await user.click(within(header).getByRole('button'));
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    expect(firstCells()[0]).toBe('Persona 01');

    await user.click(within(header).getByRole('button'));
    expect(header.getAttribute('aria-sort')).toBe('descending');
    expect(firstCells()[0]).toBe('Persona 12');
  });

  test('busca en los campos activos, también en objetos con label', async () => {
    const user = userEvent.setup();
    render(
      <DataTable columns={columns} data={people} getRowId={(p) => p.id} searchFields={searchFields} debounceMs={0} />,
    );

    await user.type(screen.getByPlaceholderText('Buscar'), 'pereira');

    await waitFor(() => expect(bodyRows()).toHaveLength(6));
    expect(screen.getByText('1-6 de 6')).toBeDefined();
  });

  test('desactivar un campo lo saca de la búsqueda; sin campos avisa', async () => {
    const user = userEvent.setup();
    render(
      <DataTable columns={columns} data={people} getRowId={(p) => p.id} searchFields={searchFields} debounceMs={0} />,
    );

    await user.type(screen.getByPlaceholderText('Buscar'), 'pereira');
    await user.click(screen.getByRole('button', { name: 'Mostrar filtros' }));
    await user.click(screen.getByRole('checkbox', { name: 'Ciudad' }));

    await waitFor(() => expect(screen.getByText('No hay resultados en la búsqueda')).toBeDefined());

    await user.click(screen.getByRole('checkbox', { name: 'Nombre' }));
    expect(screen.getByText('Active al menos un filtro para que la búsqueda funcione.')).toBeDefined();
  });

  test('limpiar la búsqueda vuelve a mostrar todo', async () => {
    const user = userEvent.setup();
    render(
      <DataTable columns={columns} data={people} getRowId={(p) => p.id} searchFields={searchFields} debounceMs={0} />,
    );

    await user.type(screen.getByPlaceholderText('Buscar'), 'pereira');
    await waitFor(() => expect(bodyRows()).toHaveLength(6));
    await user.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));

    await waitFor(() => expect(bodyRows()).toHaveLength(10));
    expect((screen.getByPlaceholderText('Buscar') as HTMLInputElement).value).toBe('');
  });

  test('selección: cuenta las filas y entrega las seleccionadas a las acciones masivas', async () => {
    const user = userEvent.setup();
    const bulk = mock((rows: Person[]) => <span>acciones para {rows.map((r) => r.id).join(',')}</span>);
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} selectable bulkActions={bulk} />);

    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila p1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila p3' }));

    expect(screen.getByText('2 seleccionados')).toBeDefined();
    expect(screen.getByText('acciones para p1,p3')).toBeDefined();

    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar todas las filas' }));
    expect(screen.getByText('10 seleccionados')).toBeDefined();
  });

  test('selección: un clic en la fila la marca y otro la desmarca', async () => {
    const user = userEvent.setup();
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} selectable />);
    const checkbox = screen.getByRole('checkbox', { name: 'Seleccionar fila p2' }) as HTMLInputElement;

    await user.click(screen.getByText('Persona 02'));
    expect(checkbox.checked).toBe(true);
    expect(bodyRows()[1]!.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('1 seleccionados')).toBeDefined();

    await user.click(screen.getByText('Persona 02'));
    expect(checkbox.checked).toBe(false);
  });

  test('onRowClick: los controles de la fila no cuentan como clic en la fila', async () => {
    const user = userEvent.setup();
    const onRowClick = mock((_row: Person) => {});
    const onButton = mock(() => {});
    const withButton: ColumnDef<Person>[] = [
      ...columns,
      { id: 'actions', cell: () => <button type="button" onClick={onButton}>Editar</button> },
    ];
    render(
      <DataTable
        columns={withButton}
        data={people}
        getRowId={(p) => p.id}
        onRowClick={onRowClick}
        isRowSelected={(p) => p.id === 'p1'}
      />,
    );

    await user.click(screen.getAllByRole('button', { name: 'Editar' })[0]!);
    expect(onButton).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();

    await user.click(screen.getByText('Persona 03'));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick.mock.calls[0]![0].id).toBe('p3');
    expect(bodyRows()[0]!.getAttribute('aria-selected')).toBe('true');
    expect(bodyRows()[2]!.getAttribute('aria-selected')).toBe('false');
  });

  test('las acciones normales se ocultan mientras hay selección', async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        columns={columns}
        data={people}
        getRowId={(p) => p.id}
        selectable
        actions={<button type="button">Crear Nuevo</button>}
        bulkActions={() => <button type="button">Eliminar</button>}
      />,
    );

    expect(screen.getByRole('button', { name: 'Crear Nuevo' })).toBeDefined();
    await user.click(screen.getByRole('checkbox', { name: 'Seleccionar fila p1' }));

    expect(screen.queryByRole('button', { name: 'Crear Nuevo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Eliminar' })).toBeDefined();
  });

  test('hideBelow oculta la columna en pantallas chicas', () => {
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} />);

    expect(screen.getByRole('columnheader', { name: 'Teléfono' }).className).toContain('hidden md:table-cell');
    expect(within(bodyRows()[0]!).getAllByRole('cell')[1]!.className).toContain('hidden md:table-cell');
  });

  test('resalta las filas indicadas', () => {
    render(<DataTable columns={columns} data={people} getRowId={(p) => p.id} highlightedRowIds={['p2']} />);

    expect(bodyRows()[1]!.className).toContain('row-highlight-animation');
    expect(bodyRows()[0]!.className).not.toContain('row-highlight-animation');
  });
});

describe('DataTable en modo servidor', () => {
  const state: TableSearch = { page: 2, pageSize: 10, search: '', dir: 'asc' };

  function renderServer(onChange = mock((_next: Partial<TableSearch>) => {})) {
    render(
      <DataTable
        columns={columns}
        data={people.slice(0, 10)}
        getRowId={(p) => p.id}
        searchFields={searchFields}
        debounceMs={0}
        server={{ total: 57, state, onChange }}
      />,
    );
    return onChange;
  }

  test('muestra el rango según la página del servidor y no recorta los datos', () => {
    renderServer();

    expect(screen.getByText('11-20 de 57')).toBeDefined();
    expect(bodyRows()).toHaveLength(10);
  });

  test('paginar pide la página al dueño del estado', async () => {
    const user = userEvent.setup();
    const onChange = renderServer();

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Última página' }));

    expect(onChange.mock.calls).toEqual([[{ page: 3 }], [{ page: 6 }]]);
  });

  test('cambiar filas por página vuelve a la página 1', async () => {
    const user = userEvent.setup();
    const onChange = renderServer();

    await user.selectOptions(screen.getByLabelText('Filas por página'), '20');

    expect(onChange).toHaveBeenLastCalledWith({ pageSize: 20, page: 1 });
  });

  test('ordenar manda el campo y la dirección y vuelve a la página 1', async () => {
    const user = userEvent.setup();
    const onChange = renderServer();

    await user.click(within(screen.getByRole('columnheader', { name: /Nombre/ })).getByRole('button'));

    expect(onChange).toHaveBeenLastCalledWith({ sort: 'name', dir: 'asc', page: 1 });
  });

  test('buscar manda el texto y los campos y vuelve a la página 1', async () => {
    const user = userEvent.setup();
    const onChange = renderServer();

    await user.type(screen.getByPlaceholderText('Buscar'), 'ana');

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ search: 'ana', fields: ['name', 'city'], page: 1 }),
    );
  });
});
