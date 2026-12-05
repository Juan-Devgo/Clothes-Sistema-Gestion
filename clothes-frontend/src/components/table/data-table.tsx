import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
  type RowData,
  type RowSelectionState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import { SortIcon } from '@/components/icons';
import { TableSkeleton } from '@/components/ui/fallback';
import { DEFAULT_TABLE_SEARCH, type TableSearch } from '@/lib/table-search';
import { Pagination, pageCountOf } from './pagination';
import { SearchBar } from './search-bar';

type Breakpoint = 'sm' | 'md' | 'lg' | 'xl';

declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Oculta la columna por debajo de ese ancho (responsive) */
    hideBelow?: Breakpoint;
    /** Clases extra para el encabezado y las celdas */
    className?: string;
  }
}

// Clases completas: Tailwind solo genera las que ve escritas.
const HIDE_BELOW: Record<Breakpoint, string> = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
};

export interface SearchField<T> {
  /** Id del campo; en modo servidor es el que recibe la API en `fields` */
  id: string;
  label: string;
  /** Texto buscable si no está en `row[id]` (modo local) */
  accessor?: (row: T) => unknown;
}

export interface ServerTable {
  /** Total de filas en el servidor (no solo las de esta página) */
  total: number;
  /** Estado de la tabla, normalmente en la URL (`useUrlTableSearch`) */
  state: TableSearch;
  onChange: (next: Partial<TableSearch>) => void;
}

interface DataTableProps<T> {
  columns: ColumnDef<T, any>[];
  data: T[];
  getRowId: (row: T) => string;
  /** Primera carga: muestra el esqueleto */
  isLoading?: boolean;
  /** Recarga con datos previos en pantalla: atenúa el cuerpo */
  isFetching?: boolean;
  emptyMessage?: string;
  /**
   * Con `server`, la tabla no pagina, ordena ni busca: pide el cambio y quien
   * es dueño del estado trae los datos. Sin `server`, hace todo en memoria.
   */
  server?: ServerTable;
  searchFields?: SearchField<T>[];
  debounceMs?: number;
  selectable?: boolean;
  /** Botones que reemplazan a `actions` mientras haya filas seleccionadas */
  bulkActions?: (rows: T[], clearSelection: () => void) => ReactNode;
  /** Botones de la barra (crear, subir, descargar) */
  actions?: ReactNode;
  /** Filas recién creadas o editadas: se resaltan con una animación */
  highlightedRowIds?: readonly string[];
  /** Clic en cualquier parte de la fila; con `selectable` y sin esto, la marca o desmarca */
  onRowClick?: (row: T) => void;
  /** Filas marcadas por fuera de la tabla (p. ej. el selector de registros) */
  isRowSelected?: (row: T) => boolean;
}

function searchableText(value: unknown): string {
  if (typeof value === 'string') return value.toLowerCase();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object' && value !== null) {
    const { label, name } = value as { label?: unknown; name?: unknown };
    const text = label ?? name;
    return typeof text === 'string' ? text.toLowerCase() : '';
  }
  return '';
}

function filterRows<T>(rows: T[], fields: SearchField<T>[], rawQuery: string): T[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query || fields.length === 0) return rows;
  return rows.filter((row) =>
    fields.some((field) => {
      const value = field.accessor ? field.accessor(row) : (row as Record<string, unknown>)[field.id];
      return searchableText(value).includes(query);
    }),
  );
}

function resolve<T>(updater: Updater<T>, current: T): T {
  return typeof updater === 'function' ? (updater as (old: T) => T)(current) : updater;
}

function Checkbox({ label, checked, indeterminate = false, onChange }: { label: string; checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = indeterminate;
      }}
      onChange={(event) => onChange(event.target.checked)}
      className="size-4 cursor-pointer accent-pink-600"
    />
  );
}

function selectionColumn<T>(): ColumnDef<T> {
  return {
    id: '__select',
    enableSorting: false,
    meta: { className: 'w-10' },
    header: ({ table }) => (
      <Checkbox
        label="Seleccionar todas las filas"
        checked={table.getIsAllPageRowsSelected()}
        indeterminate={table.getIsSomePageRowsSelected()}
        onChange={(checked) => table.toggleAllPageRowsSelected(checked)}
      />
    ),
    cell: ({ row }) => (
      <Checkbox label={`Seleccionar fila ${row.id}`} checked={row.getIsSelected()} onChange={(checked) => row.toggleSelected(checked)} />
    ),
  };
}

// Los controles de la fila (checkbox, radio, botones, enlaces) hacen lo suyo
const CONTROLS = 'a, button, input, select, textarea, label, [role="button"]';

/**
 * Clic que sí es de la fila: no de un control dentro de ella, ni de un portal
 * (modal abierto desde la fila, que burbujea por el árbol de React), ni el
 * final de arrastrar para seleccionar texto.
 */
function isRowClick(event: MouseEvent<HTMLTableRowElement>): boolean {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target) || target.closest(CONTROLS)) return false;
  return !window.getSelection()?.toString();
}

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

/** Clases de una columna (responsive y extra), iguales en encabezado y celdas */
function columnClass(meta?: { hideBelow?: Breakpoint; className?: string }): string {
  return `${meta?.hideBelow ? HIDE_BELOW[meta.hideBelow] : ''} ${meta?.className ?? ''}`;
}

/** Qué hace el clic en una fila: `onRowClick`, o marcarla si la tabla es seleccionable */
function rowClickAction<T>(onRowClick: ((row: T) => void) | undefined, selectable: boolean): ((row: Row<T>) => void) | undefined {
  if (onRowClick) return (row) => onRowClick(row.original);
  if (selectable) return (row) => row.toggleSelected();
  return undefined;
}

interface BodyRowsProps<T> {
  rows: Row<T>[];
  columnCount: number;
  isLoading: boolean;
  isEmpty: boolean;
  emptyMessage: string;
  selectable: boolean;
  isRowSelected?: (row: T) => boolean;
  clickRow?: (row: Row<T>) => void;
  highlighted: ReadonlySet<string>;
}

/** Cuerpo de la tabla: esqueleto en la primera carga, mensaje si no hay filas, o las filas */
function BodyRows<T>({ rows, columnCount, isLoading, isEmpty, emptyMessage, selectable, isRowSelected, clickRow, highlighted }: BodyRowsProps<T>) {
  if (isLoading && isEmpty) {
    return (
      <tr>
        <td colSpan={columnCount} className="p-0">
          <TableSkeleton />
        </td>
      </tr>
    );
  }
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={columnCount} className="py-8 text-center text-gray-500">
          {emptyMessage}
        </td>
      </tr>
    );
  }
  return rows.map((row) => (
    <tr
      key={row.id}
      aria-selected={selectable ? row.getIsSelected() : isRowSelected?.(row.original)}
      onClick={
        clickRow &&
        ((event) => {
          if (isRowClick(event)) clickRow(row);
        })
      }
      className={`border-b border-gray-100 transition-colors odd:bg-white even:bg-gray-100 hover:bg-pink-50 aria-selected:bg-pink-100 ${
        clickRow ? 'cursor-pointer' : ''
      } ${highlighted.has(row.id) ? 'row-highlight-animation' : ''}`}
    >
      {row.getVisibleCells().map((cell) => (
        <td key={cell.id} className={`px-4 py-3.5 whitespace-nowrap text-gray-700 ${columnClass(cell.column.columnDef.meta)}`}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </td>
      ))}
    </tr>
  ));
}

export function DataTable<T>({
  columns,
  data,
  getRowId,
  isLoading = false,
  isFetching = false,
  emptyMessage = 'No hay resultados en la búsqueda',
  server,
  searchFields = [],
  debounceMs,
  selectable = false,
  bulkActions,
  actions,
  highlightedRowIds = [],
  onRowClick,
  isRowSelected,
}: DataTableProps<T>) {
  const [localState, setLocalState] = useState<TableSearch>(DEFAULT_TABLE_SEARCH);
  const state = server?.state ?? localState;

  function update(next: Partial<TableSearch>) {
    if (server) server.onChange(next);
    else setLocalState((current) => ({ ...current, ...next }));
  }

  const isServer = Boolean(server);
  const activeFieldsKey = (state.fields ?? searchFields.map((field) => field.id)).join(',');
  const rows = useMemo(() => {
    if (isServer) return data;
    const active = activeFieldsKey.split(',');
    return filterRows(data, searchFields.filter((field) => active.includes(field.id)), state.search);
  }, [isServer, data, searchFields, activeFieldsKey, state.search]);

  const total = server ? server.total : rows.length;
  const pageCount = pageCountOf(total, state.pageSize);
  const page = Math.min(state.page, pageCount);

  // Con `?page=99` en la URL o tras borrar la última fila de la última página.
  useEffect(() => {
    if (server && !isLoading && server.total > 0 && state.page > pageCount) server.onChange({ page: pageCount });
  }, [server, isLoading, state.page, pageCount]);

  // La selección vale para lo que se ve: se limpia al cambiar página, orden o búsqueda.
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const viewKey = JSON.stringify([page, state.pageSize, state.search, activeFieldsKey, state.sort, state.dir]);
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  if (prevViewKey !== viewKey) {
    setPrevViewKey(viewKey);
    setRowSelection({});
  }

  // Referencias estables: los memos de TanStack comparan por identidad. Un array
  // nuevo por render recalcula el modelo ordenado en cada render.
  const sorting = useMemo<SortingState>(
    () => (state.sort ? [{ id: state.sort, desc: state.dir === 'desc' }] : []),
    [state.sort, state.dir],
  );
  const pagination = useMemo(() => ({ pageIndex: page - 1, pageSize: state.pageSize }), [page, state.pageSize]);

  const allColumns = useMemo(() => (selectable ? [selectionColumn<T>(), ...columns] : columns), [selectable, columns]);

  const table = useReactTable({
    data: rows,
    columns: allColumns,
    getRowId,
    state: { sorting, pagination, rowSelection },
    manualPagination: isServer,
    manualSorting: isServer,
    // La página la controla `update` (vuelve a 1 al ordenar o buscar). Con el
    // reseteo automático, TanStack encola `resetPageIndex` en cada recálculo del
    // modelo y el `setState` interno re-renderiza en bucle (cuelga el navegador).
    autoResetPageIndex: false,
    rowCount: total,
    sortDescFirst: false,
    enableRowSelection: selectable,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    onRowSelectionChange: setRowSelection,
    onSortingChange: (updater) => {
      const [first] = resolve(updater, sorting);
      update(first ? { sort: first.id, dir: first.desc ? 'desc' : 'asc', page: 1 } : { sort: undefined, dir: 'asc', page: 1 });
    },
  });

  const selectedRows = table.getSelectedRowModel().rows.map((row) => row.original);
  const highlighted = new Set(highlightedRowIds);
  const visibleRows = table.getRowModel().rows;
  const columnCount = table.getVisibleLeafColumns().length;
  const clickRow = rowClickAction(onRowClick, selectable);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          {searchFields.length > 0 && (
            <SearchBar
              fields={searchFields}
              query={state.search}
              activeFields={state.fields}
              debounceMs={debounceMs}
              onChange={({ search, fields }) => update({ search, fields, page: 1 })}
            />
          )}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1 sm:gap-2">
          {selectedRows.length > 0 ? (
            <>
              <span className="text-xs font-medium whitespace-nowrap text-gray-500 sm:text-sm">{selectedRows.length} seleccionados</span>
              {bulkActions?.(selectedRows, () => setRowSelection({}))}
            </>
          ) : (
            actions
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-gray-200">
        <div className="minimal-scrollbar min-h-0 flex-1 overflow-auto">
          <table className="min-w-full border-collapse text-left text-sm" aria-busy={isLoading || isFetching}>
            <thead className="sticky top-0 z-[1] bg-white shadow-[0_1px_0_0_var(--color-gray-200)]">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    const content = header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext());
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={sorted ? ARIA_SORT[sorted] : undefined}
                        className={`px-4 py-3 text-sm font-semibold whitespace-nowrap text-gray-800 md:text-base ${columnClass(header.column.columnDef.meta)}`}
                      >
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="-mx-1 inline-flex cursor-pointer items-center gap-1 rounded px-1 hover:text-pink-700"
                          >
                            {content}
                            <SortIcon direction={sorted} />
                          </button>
                        ) : (
                          content
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className={`transition-opacity ${isFetching && !isLoading ? 'opacity-60' : ''}`}>
              <BodyRows
                rows={visibleRows}
                columnCount={columnCount}
                isLoading={isLoading}
                isEmpty={data.length === 0}
                emptyMessage={emptyMessage}
                selectable={selectable}
                isRowSelected={isRowSelected}
                clickRow={clickRow}
                highlighted={highlighted}
              />
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          pageSize={state.pageSize}
          total={total}
          onPageChange={(next) => update({ page: next })}
          onPageSizeChange={(pageSize) => update({ pageSize, page: 1 })}
        />
      </div>
    </div>
  );
}
