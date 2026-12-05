import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { FormButtons, submitWith } from '@/components/form/record-form';
import { CheckedIcon } from '@/components/icons';
import { Modal } from '@/components/ui/modal';
import { useListQuery } from '@/hooks/use-list-query';
import type { Query } from '@/lib/api/client';
import type { Identified } from '@/lib/api/resource';
import type { Paginated } from '@/lib/api/types';
import { DEFAULT_TABLE_SEARCH, type TableSearch } from '@/lib/table-search';
import { DataTable, type SearchField } from './data-table';

/** Páginas del servidor, o una lista completa que se filtra en el navegador */
export type PickerSource<T> =
  | { queryKey: readonly unknown[]; fetchPage: (query: Query, signal?: AbortSignal) => Promise<Paginated<T>> }
  | { rows: readonly T[]; isLoading: boolean };

export interface RecordPickerProps<T extends Identified> {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  source: PickerSource<T>;
  columns: ColumnDef<T, any>[];
  searchFields: SearchField<T>[];
  rowName: (row: T) => string;
  /** Ya elegidos antes (p. ej. eventos vinculados): se ven pero no se marcan */
  disabledIds?: ReadonlySet<string>;
  /** Lo que ya estaba elegido (editar la selección) */
  initialSelected?: readonly T[];
  /** Confirmar sin nada elegido (para vaciar la selección) */
  allowEmpty?: boolean;
  /** Elegir uno solo (radios); por defecto varios */
  single?: boolean;
  confirmLabel: (count: number) => string;
  isPending?: boolean;
  onConfirm: (rows: T[]) => void;
}

const NO_ROWS: never[] = [];
const noPage = () => Promise.reject(new Error('Sin servidor'));

/** Filas visibles: la página del servidor o la lista local completa */
function useSourceRows<T>(source: PickerSource<T>, search: TableSearch) {
  const server = 'fetchPage' in source ? source : null;
  const list = useListQuery<T>(server?.queryKey ?? ['picker-local'], server?.fetchPage ?? noPage, search, { enabled: server !== null });
  if (server) {
    return { data: list.data?.data ?? NO_ROWS, isLoading: list.isPending, isFetching: list.isFetching, total: list.data?.total ?? 0 };
  }
  const local = source as Extract<PickerSource<T>, { rows: readonly T[] }>;
  return { data: [...local.rows], isLoading: local.isLoading, isFetching: false, total: local.rows.length };
}

/** Elegir varios registros de una tabla con búsqueda y páginas del servidor */
export function RecordPicker<T extends Identified>(props: RecordPickerProps<T>) {
  return (
    <Modal isOpen={props.isOpen} onClose={props.onClose} title={props.title} size="lg">
      {props.isOpen && <PickerBody {...props} />}
    </Modal>
  );
}

function PickerBody<T extends Identified>({
  onClose,
  source,
  columns,
  searchFields,
  rowName,
  disabledIds,
  initialSelected = NO_ROWS,
  allowEmpty = false,
  single = false,
  confirmLabel,
  isPending = false,
  onConfirm,
}: RecordPickerProps<T>) {
  const [search, setSearch] = useState<TableSearch>({ ...DEFAULT_TABLE_SEARCH, pageSize: 10 });
  const [selected, setSelected] = useState<ReadonlyMap<string, T>>(() => new Map(initialSelected.map((row) => [row.id, row])));
  const list = useSourceRows(source, search);
  const isServer = 'fetchPage' in source;

  const toggle = (row: T) =>
    setSelected((current) => {
      if (single) return new Map(current.has(row.id) ? [] : [[row.id, row]]);
      const next = new Map(current);
      if (!next.delete(row.id)) next.set(row.id, row);
      return next;
    });

  const withCheckbox = useMemo<ColumnDef<T, any>[]>(
    () => [
      {
        id: 'pick',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const disabled = disabledIds?.has(row.original.id) ?? false;
          return (
            <input
              type={single ? 'radio' : 'checkbox'}
              aria-label={`Seleccionar ${rowName(row.original)}`}
              title={disabled ? 'Ya está vinculado' : undefined}
              checked={disabled || selected.has(row.original.id)}
              disabled={disabled}
              onChange={() => toggle(row.original)}
              className="size-4 cursor-pointer accent-pink-600 disabled:cursor-not-allowed"
            />
          );
        },
      },
      ...columns,
    ],
    [columns, disabledIds, rowName, selected, single],
  );

  const chosen = [...selected.values()];
  return (
    <div className="flex flex-col gap-3">
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-gray-500">{chosen.length} seleccionado(s):</span>
          {chosen.map((row) => (
            <span key={row.id} className="flex items-center gap-1 rounded-full bg-pink-100 px-2.5 py-0.5 text-pink-800">
              {rowName(row)}
              <button type="button" aria-label={`Quitar ${rowName(row)}`} className="cursor-pointer" onClick={() => toggle(row)}>
                &times;
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex max-h-[50vh] min-h-0 flex-col">
        <DataTable
          columns={withCheckbox}
          data={list.data}
          getRowId={(row) => row.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          emptyMessage="No hay registros para mostrar."
          server={
            isServer
              ? { total: list.total, state: search, onChange: (next) => setSearch((current) => ({ ...current, ...next })) }
              : undefined
          }
          searchFields={searchFields}
          onRowClick={(row) => {
            if (!disabledIds?.has(row.id)) toggle(row);
          }}
          isRowSelected={(row) => selected.has(row.id)}
        />
      </div>
      <form onSubmit={submitWith(() => onConfirm(chosen))}>
        <FormButtons
          isPending={isPending}
          submitLabel={confirmLabel(chosen.length)}
          icon={<CheckedIcon className="size-5" />}
          color="bg-pink-600 hover:bg-pink-700"
          disabled={!allowEmpty && chosen.length === 0}
          onCancel={onClose}
        />
      </form>
    </div>
  );
}
