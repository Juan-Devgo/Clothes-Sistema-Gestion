import type { ReactNode } from 'react';
import { FormButtons, submitWith } from '@/components/form/record-form';
import { DeleteIcon, DownloadIcon, WarningIcon } from '@/components/icons';

const confirmWith = (onConfirm: () => void) => submitWith(() => onConfirm());

interface DialogProps {
  isPending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmación de borrado de varios registros, con la lista de lo que se borra */
export function BulkDeleteConfirm({
  names,
  plural,
  warning,
  ...dialog
}: DialogProps & { names: readonly string[]; plural: string; warning?: ReactNode }) {
  return (
    <form onSubmit={confirmWith(dialog.onConfirm)} className="flex flex-col items-center text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-red-100">
        <WarningIcon />
      </div>
      <h3 className="mb-2 text-lg font-semibold text-gray-900">Confirmar eliminación masiva</h3>
      <p className="mb-4 text-gray-500">
        ¿Estás seguro de que deseas eliminar {names.length} {plural}? Esta acción no se puede deshacer.
      </p>
      {warning && (
        <div role="note" className="mb-4 w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {warning}
        </div>
      )}
      <div className="mb-6 w-full rounded-lg border border-gray-200 bg-gray-50 text-left">
        <p className="border-b border-gray-200 px-4 py-2 text-sm text-gray-500">Registros seleccionados ({names.length})</p>
        <ol className="minimal-scrollbar max-h-48 overflow-auto px-4 py-2 text-sm text-gray-900">
          {names.map((name, index) => (
            <li key={`${index}-${name}`} className="flex gap-2 py-0.5">
              <span className="w-6 shrink-0 text-gray-400">{index + 1}</span>
              <span className="truncate">{name}</span>
            </li>
          ))}
        </ol>
      </div>
      <FormButtons
        isPending={dialog.isPending}
        submitLabel={`Eliminar ${names.length} registros`}
        pendingLabel="Eliminando..."
        color="bg-red-600 hover:bg-red-700"
        icon={<DeleteIcon />}
        onCancel={dialog.onCancel}
      />
    </form>
  );
}

/** Confirmación de descarga a Excel */
export function DownloadConfirm({ count, plural, ...dialog }: DialogProps & { count: number; plural: string }) {
  return (
    <form onSubmit={confirmWith(dialog.onConfirm)} className="flex flex-col items-center text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
        <DownloadIcon className="size-8" />
      </div>
      <h3 className="mb-2 text-lg font-semibold text-gray-900">Confirmar descarga</h3>
      <p className="mb-6 text-gray-500">
        Se exportarán {count} {plural} a un archivo Excel (.xlsx). ¿Desea continuar?
      </p>
      <FormButtons
        isPending={dialog.isPending}
        submitLabel={`Descargar ${count} registros`}
        pendingLabel="Descargando..."
        color="bg-indigo-600 hover:bg-indigo-700"
        icon={<DownloadIcon className="size-5" />}
        onCancel={dialog.onCancel}
      />
    </form>
  );
}
