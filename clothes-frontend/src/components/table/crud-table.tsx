import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import toast from 'react-hot-toast';
import { ConfirmDelete } from '@/components/form/record-form';
import { DeleteIcon, EditIcon } from '@/components/icons';
import { Modal, type ModalSize } from '@/components/ui/modal';
import { buildWorkbook, saveBlob, timestampedName, type ExcelSpec } from '@/lib/excel';
import { useHighlight } from '@/hooks/use-highlight';
import { bulkMessage, type RecordFormProps } from '@/hooks/use-record-form';
import { useListQuery } from '@/hooks/use-list-query';
import { useUrlTableSearch } from '@/hooks/use-url-table-search';
import type { Identified, ResourceApi } from '@/lib/api/resource';
import { BulkDeleteConfirm, DownloadConfirm } from './bulk-dialogs';
import { UploadDialog } from './upload-dialog';
import { DataTable, type SearchField } from './data-table';
import { TableActionButton } from './table-action-button';

type ModalState<T> =
  | { kind: 'create' }
  | { kind: 'edit' | 'delete'; row: T }
  | { kind: 'bulkEdit' | 'bulkDelete'; rows: T[] }
  /** Sin `rows`: todos los registros */
  | { kind: 'download'; rows?: T[] }
  | { kind: 'upload' }
  | null;

/** Acciones sobre varios registros; cada una se activa por separado */
export interface BulkOptions<T> {
  /** `eventos`: "3 eventos actualizados." */
  plural: string;
  feminine?: boolean;
  edit?: boolean;
  delete?: boolean;
  /** Descargar la selección o todo a Excel */
  excel?: ExcelSpec<any>;
  /** Cargar desde Excel con la misma plantilla que `excel` */
  upload?: boolean;
  /** Aviso del borrado masivo */
  deleteWarning?: (rows: T[]) => ReactNode;
}

interface RowButtonProps {
  label: string;
  onClick: () => void;
  color: string;
  children: ReactNode;
}

/** Botón de ícono de una fila */
export function RowButton({ label, onClick, color, children }: RowButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`cursor-pointer rounded px-2 py-1 text-white transition-colors ${color}`}
    >
      {children}
    </button>
  );
}

/** Columna de botón por fila (Editar, Eliminar, Pedidos…) */
export function buttonColumn<T>(id: string, header: string, cell: (row: T) => ReactNode): ColumnDef<T> {
  return { id, header, enableSorting: false, meta: { className: 'w-24 text-center' }, cell: ({ row }) => cell(row.original) };
}

export interface CrudTableProps<T extends Identified> {
  resource: ResourceApi<T, never, never>;
  /** `Proveedor`: títulos "Nuevo Proveedor", "Edición Proveedor"… */
  noun: string;
  /** "Nuevo" o "Nueva" */
  newLabel?: string;
  columns: ColumnDef<T, any>[];
  searchFields?: SearchField<T>[];
  rowName: (row: T) => string;
  /** Sin registros y sin búsqueda: `No hay proveedores registrados.` */
  emptyMessage: string;
  deletedMessage: string;
  Form: ComponentType<RecordFormProps<T>>;
  /** Aviso de lo que se borra junto con el registro */
  deleteWarning?: (row: T) => ReactNode;
  /** Columnas de botones propias del módulo; van antes de Editar */
  rowActions?: ColumnDef<T, any>[];
  /** Botones extra de la barra (subir, descargar) */
  actions?: ReactNode;
  bulk?: BulkOptions<T>;
  modalSize?: ModalSize;
  /** Filas resaltadas por fuera (carga masiva, edición masiva) */
  highlightedRowIds?: readonly string[];
  /** Otras consultas que cambian con el módulo (una venta mueve stock y cuentas) */
  refreshKeys?: readonly (readonly unknown[])[];
  /** Clic en la fila (abrir detalles); sin esto, el clic marca la fila para las acciones masivas */
  onRowClick?: (row: T) => void;
}

/**
 * Tabla de un módulo con listado: búsqueda, orden y página en la URL, y los
 * modales de crear, editar y eliminar de la app anterior.
 */
export function CrudTable<T extends Identified>({
  resource,
  noun,
  newLabel = 'Nuevo',
  columns,
  searchFields,
  rowName,
  emptyMessage,
  deletedMessage,
  Form,
  deleteWarning,
  rowActions = [],
  actions,
  bulk,
  modalSize,
  highlightedRowIds = [],
  refreshKeys = [],
  onRowClick,
}: CrudTableProps<T>) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useUrlTableSearch();
  const list = useListQuery(resource.key, resource.list, search);
  const [modal, setModal] = useState<ModalState<T>>(null);
  const [highlighted, highlight] = useHighlight();
  const [clearSelection, setClearSelection] = useState<() => void>(() => () => {});
  const close = () => setModal(null);
  const lower = noun.toLowerCase();

  const refresh = () =>
    Promise.all([resource.key, ...refreshKeys].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const remove = useMutation({
    mutationFn: resource.remove,
    onSuccess: () => {
      toast.success(deletedMessage);
      close();
      void refresh();
    },
  });

  const removeMany = useMutation({
    mutationFn: resource.removeMany,
    onSuccess: ({ deleted }) => {
      if (bulk) toast.success(bulkMessage(deleted, bulk, 'eliminad'));
      clearSelection();
      close();
      void refresh();
    },
  });

  const download = useMutation({
    mutationFn: async (rows?: T[]) => {
      const spec = bulk!.excel!;
      const records = await resource.exportRows(rows?.map((row) => row.id));
      saveBlob(await buildWorkbook(spec, records), timestampedName(spec.plural));
      return records.length;
    },
    onSuccess: (count) => {
      toast.success(`${count} registros descargados correctamente.`);
      close();
    },
  });

  function handleSaved(saved?: T) {
    if (modal?.kind === 'bulkEdit') {
      highlight(modal.rows.map((row) => row.id));
      clearSelection();
    } else if (saved) {
      highlight([saved.id]);
    }
    close();
    void refresh();
  }

  function bulkActions(rows: T[], clear: () => void) {
    if (!bulk) return null;
    const open = (kind: 'bulkEdit' | 'bulkDelete' | 'download') => {
      setClearSelection(() => clear);
      setModal({ kind, rows });
    };
    return (
      <>
        {bulk.edit && <TableActionButton variant="edit" onClick={() => open('bulkEdit')} />}
        {bulk.excel && <TableActionButton variant="download" label="Descargar selección" onClick={() => open('download')} />}
        {bulk.delete && <TableActionButton variant="delete" onClick={() => open('bulkDelete')} />}
      </>
    );
  }

  const allColumns = useMemo<ColumnDef<T, any>[]>(
    () => [
      ...columns,
      ...rowActions,
      buttonColumn<T>('edit', 'Editar', (row) => (
        <RowButton label={`Editar ${lower} ${rowName(row)}`} color="bg-blue-500 hover:bg-blue-700" onClick={() => setModal({ kind: 'edit', row })}>
          <EditIcon />
        </RowButton>
      )),
      buttonColumn<T>('delete', 'Eliminar', (row) => (
        <RowButton label={`Eliminar ${lower} ${rowName(row)}`} color="bg-red-500 hover:bg-red-700" onClick={() => setModal({ kind: 'delete', row })}>
          <DeleteIcon />
        </RowButton>
      )),
    ],
    [columns, rowActions, lower, rowName],
  );

  const toolbar = (
    <>
      <TableActionButton variant="create" onClick={() => setModal({ kind: 'create' })} />
      {actions}
      {bulk?.upload && bulk.excel && <TableActionButton variant="upload" onClick={() => setModal({ kind: 'upload' })} />}
      {bulk?.excel && <TableActionButton variant="download" onClick={() => setModal({ kind: 'download' })} />}
    </>
  );
  const isEmpty = list.data?.total === 0 && !search.search.trim();
  const editing = modal?.kind === 'edit' ? modal.row : null;
  const deleting = modal?.kind === 'delete' ? modal.row : null;
  const selected = modal && 'rows' in modal ? (modal.rows ?? null) : null;
  const total = list.data?.total ?? 0;

  return (
    <>
      {isEmpty ? (
        <div className="flex flex-col items-center justify-center gap-4 py-12 text-gray-500">
          <p>{emptyMessage}</p>
          <div className="flex gap-2">{toolbar}</div>
        </div>
      ) : (
        <DataTable
          columns={allColumns}
          data={list.data?.data ?? []}
          getRowId={(row) => row.id}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          server={{ total, state: search, onChange: setSearch }}
          searchFields={searchFields}
          selectable={Boolean(bulk?.edit || bulk?.delete || bulk?.excel)}
          bulkActions={bulkActions}
          highlightedRowIds={[...highlighted, ...highlightedRowIds]}
          actions={toolbar}
          onRowClick={onRowClick}
        />
      )}

      <Modal isOpen={modal?.kind === 'create'} onClose={close} title={`${newLabel} ${noun}`} size={modalSize}>
        <Form record={null} onSaved={handleSaved} onCancel={close} />
      </Modal>
      <Modal isOpen={editing !== null} onClose={close} title={`Edición ${noun}`} size={modalSize}>
        {editing && <Form key={editing.id} record={editing} onSaved={handleSaved} onCancel={close} />}
      </Modal>
      {bulk && (
        <>
          <Modal isOpen={modal?.kind === 'bulkEdit'} onClose={close} title={`Edición masiva (${selected?.length ?? 0} registros)`} size={modalSize}>
            {modal?.kind === 'bulkEdit' && (
              <Form record={null} bulk={{ ids: modal.rows.map((row) => row.id), plural: bulk.plural, feminine: bulk.feminine }} onSaved={handleSaved} onCancel={close} />
            )}
          </Modal>
          <Modal isOpen={modal?.kind === 'bulkDelete'} onClose={close} title="Eliminación masiva">
            {modal?.kind === 'bulkDelete' && (
              <BulkDeleteConfirm
                names={modal.rows.map(rowName)}
                plural={bulk.plural}
                warning={bulk.deleteWarning?.(modal.rows)}
                isPending={removeMany.isPending}
                onConfirm={() => removeMany.mutate(modal.rows.map((row) => row.id))}
                onCancel={close}
              />
            )}
          </Modal>
          {bulk.upload && bulk.excel && (
            <Modal
              isOpen={modal?.kind === 'upload'}
              onClose={() => {
                // Cerrar con Escape tras cargar también debe mostrar lo nuevo
                close();
                void refresh();
              }}
              title="Subir datos"
              size="xl"
            >
              {modal?.kind === 'upload' && (
                <UploadDialog
                  spec={bulk.excel}
                  total={total}
                  importRows={resource.importRows}
                  onClose={(loaded) => {
                    close();
                    if (loaded) void refresh();
                  }}
                />
              )}
            </Modal>
          )}
          <Modal isOpen={modal?.kind === 'download'} onClose={close} title="Descargar datos">
            {modal?.kind === 'download' && (
              <DownloadConfirm
                count={modal.rows?.length ?? total}
                plural={bulk.plural}
                isPending={download.isPending}
                onConfirm={() => download.mutate(modal.rows)}
                onCancel={close}
              />
            )}
          </Modal>
        </>
      )}
      <Modal isOpen={deleting !== null} onClose={close} title={`Eliminación ${noun}`}>
        {deleting && (
          <ConfirmDelete
            name={rowName(deleting)}
            warning={deleteWarning?.(deleting)}
            isPending={remove.isPending}
            onConfirm={() => remove.mutate(deleting.id)}
            onCancel={close}
          />
        )}
      </Modal>
    </>
  );
}
