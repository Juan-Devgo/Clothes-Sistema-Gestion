import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { ButtonSpinner, FormAlert } from '@/components/form/record-form';
import { CheckedIcon, DownloadIcon, UploadIcon, WarningIcon } from '@/components/icons';
import { ApiError, type FieldErrors } from '@/lib/api/client';
import type { ImportBody } from '@/lib/api/resource';
import { buildWorkbook, columnValue, readWorkbook, saveBlob, type ExcelSpec } from '@/lib/excel';
import { errorMessage } from '@/lib/query-client';

type Row = Record<string, unknown>;
type Step = 'pick' | 'review' | 'replace' | 'done';

interface UploadDialogProps {
  spec: ExcelSpec<any>;
  /** Registros actuales: `replace` los pide como confirmación */
  total: number;
  importRows: (body: ImportBody) => Promise<{ created: number; deleted: number }>;
  /** Al cerrar; `loaded` si se cargó algo */
  onClose: (loaded: boolean) => void;
}

const ROW_ERROR = /^rows\.(\d+)\.(.+)$/;

/** `rows.<i>.<campo>` del backend, por fila */
function rowErrorsOf(fieldErrors: FieldErrors): Map<number, FieldErrors> {
  const byRow = new Map<number, FieldErrors>();
  for (const [key, messages] of Object.entries(fieldErrors)) {
    const match = ROW_ERROR.exec(key);
    if (!match) continue;
    const index = Number(match[1]);
    byRow.set(index, { ...byRow.get(index), [match[2]!]: messages });
  }
  return byRow;
}

const shown = (value: unknown) => (value === null || value === undefined ? '' : String(value));

const button = 'flex cursor-pointer items-center justify-center gap-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const secondary = `${button} border border-gray-300 text-gray-700 hover:bg-gray-50`;

function StepHeader({ icon, tone, title, children }: { icon: ReactNode; tone: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <div className={`flex size-16 items-center justify-center rounded-full ${tone}`}>{icon}</div>
      <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
      {children}
    </div>
  );
}

/**
 * Carga masiva desde Excel o CSV: elegir archivo, revisar las filas, agregar o
 * reemplazar todo. El backend valida todo antes de escribir; las filas con
 * error se marcan y se pueden omitir.
 */
export function UploadDialog({ spec, total, importRows, onClose }: UploadDialogProps) {
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('pick');
  const [rows, setRows] = useState<Row[]>([]);
  const [rowErrors, setRowErrors] = useState<Map<number, FieldErrors>>(new Map());

  const upload = useMutation({
    mutationFn: importRows,
    meta: { silentError: true },
    onSuccess: () => setStep('done'),
    onError: (error) => {
      setStep('review');
      if (error instanceof ApiError && error.fieldErrors) setRowErrors(rowErrorsOf(error.fieldErrors));
    },
  });
  const formError = upload.error && rowErrors.size === 0 ? errorMessage(upload.error) : undefined;

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = await readWorkbook(spec, file);
      if (parsed.length === 0) {
        toast.error('El archivo no contiene datos.');
        return;
      }
      setRows(parsed);
      setRowErrors(new Map());
      upload.reset();
      setStep('review');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al procesar el archivo.');
    }
  }

  async function downloadTemplate() {
    saveBlob(await buildWorkbook(spec, []), `${spec.plural}.xlsx`);
  }

  function omitErrors() {
    setRows(rows.filter((_, index) => !rowErrors.has(index)));
    setRowErrors(new Map());
    upload.reset();
  }

  const send = (mode: ImportBody['mode']) =>
    upload.mutate(mode === 'replace' ? { rows, mode, confirm: total } : { rows, mode });

  if (step === 'pick') {
    return (
      <div className="flex flex-col items-center gap-4">
        <StepHeader icon={<UploadIcon className="size-8" />} tone="bg-cyan-100 text-cyan-700" title={`Selección de datos de ${spec.plural}`}>
          <p className="max-w-md text-sm text-gray-500">
            Seleccione un archivo Excel (.xlsx) o CSV (.csv) con los datos a importar. Si necesita la plantilla puede
            descargarla aquí.
          </p>
        </StepHeader>
        <input ref={input} type="file" accept=".xlsx,.csv" aria-label="Archivo de datos" className="hidden" onChange={handleFile} />
        <div className="flex w-full flex-col gap-2 sm:flex-row">
          <button type="button" className={`${secondary} flex-1`} onClick={() => onClose(false)}>
            Cancelar
          </button>
          <button type="button" className={`${button} flex-1 bg-indigo-600 text-white hover:bg-indigo-700`} onClick={downloadTemplate}>
            <DownloadIcon className="size-5" />
            Descargar Plantilla
          </button>
          <button type="button" className={`${button} flex-1 bg-cyan-700 text-white hover:bg-cyan-800`} onClick={() => input.current?.click()}>
            <UploadIcon className="size-5" />
            Seleccionar Archivo
          </button>
        </div>
      </div>
    );
  }

  if (step === 'done') {
    const { created, deleted } = upload.data ?? { created: 0, deleted: 0 };
    return (
      <div className="flex flex-col items-center gap-4">
        <StepHeader icon={<CheckedIcon className="size-8" />} tone="bg-green-100 text-green-700" title="Carga completada">
          <p className="text-sm text-gray-500">
            {deleted > 0 ? `Se crearon ${created} ${spec.plural} y se eliminaron ${deleted}.` : `Se crearon ${created} ${spec.plural}.`}
          </p>
        </StepHeader>
        <button type="button" className={`${button} w-full bg-green-700 text-white hover:bg-green-800`} onClick={() => onClose(true)}>
          <CheckedIcon className="size-5" />
          Cerrar
        </button>
      </div>
    );
  }

  if (step === 'replace') {
    return (
      <div className="flex flex-col items-center gap-4">
        <StepHeader icon={<WarningIcon />} tone="bg-red-100" title="Reemplazar todo">
          <p className="max-w-md text-sm text-gray-500">
            Se eliminarán los {total} {spec.plural} actuales y se cargarán {rows.length} nuevos. Esta acción no se puede deshacer.
          </p>
        </StepHeader>
        <FormAlert message={formError} />
        <div className="flex w-full gap-2">
          <button type="button" className={`${secondary} flex-1`} disabled={upload.isPending} onClick={() => setStep('review')}>
            Volver
          </button>
          <button
            type="button"
            className={`${button} flex-1 bg-red-600 text-white hover:bg-red-700`}
            disabled={upload.isPending}
            onClick={() => send('replace')}
          >
            {upload.isPending && <ButtonSpinner />}
            {upload.isPending ? 'Cargando...' : 'Sí, reemplazar'}
          </button>
        </div>
      </div>
    );
  }

  const hasErrors = rowErrors.size > 0;
  return (
    <div className="flex flex-col gap-4">
      <StepHeader
        icon={hasErrors ? <WarningIcon /> : <CheckedIcon className="size-8" />}
        tone={hasErrors ? 'bg-amber-100' : 'bg-green-100 text-green-700'}
        title="Revisión de datos"
      >
        <p className="text-sm text-gray-500">{rows.length} registros listos para cargar.</p>
        {hasErrors && (
          <p className="text-sm font-medium text-red-700">{rowErrors.size} filas con errores. Corrija el archivo u omítalas.</p>
        )}
      </StepHeader>
      <FormAlert message={formError} />
      <div className="minimal-scrollbar max-h-72 overflow-auto rounded-lg border border-gray-200">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-gray-50 text-gray-600">
            <tr>
              <th className="px-3 py-2 text-center">#</th>
              {spec.columns.map((column) => (
                <th key={column.key} className="px-3 py-2 whitespace-nowrap">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const errors = rowErrors.get(index);
              return (
                <tr key={index} className={`border-t border-gray-100 ${errors ? 'bg-red-50' : ''}`}>
                  <td className="px-3 py-1.5 text-center text-gray-400">{index + 1}</td>
                  {spec.columns.map((column) => {
                    const messages = errors?.[column.key];
                    return (
                      <td
                        key={column.key}
                        title={messages?.join(', ')}
                        className={`max-w-48 truncate px-3 py-1.5 ${messages ? 'bg-red-200 font-medium text-red-900' : 'text-gray-800'}`}
                      >
                        {shown(columnValue(column, row))}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className={`${secondary} flex-1`} disabled={upload.isPending} onClick={() => onClose(false)}>
          Cancelar
        </button>
        {hasErrors && (
          <button type="button" className={`${button} flex-1 bg-amber-500 text-white hover:bg-amber-600`} onClick={omitErrors}>
            Omitir {rowErrors.size} filas con errores
          </button>
        )}
        <button
          type="button"
          className={`${button} flex-1 bg-green-700 text-white hover:bg-green-800`}
          disabled={upload.isPending || hasErrors || rows.length === 0}
          onClick={() => send('append')}
        >
          {upload.isPending && <ButtonSpinner />}
          {upload.isPending ? 'Cargando...' : 'Agregar'}
        </button>
        <button
          type="button"
          className={`${button} flex-1 bg-red-600 text-white hover:bg-red-700`}
          disabled={upload.isPending || hasErrors || rows.length === 0}
          onClick={() => {
            upload.reset();
            setStep('replace');
          }}
        >
          Reemplazar Todo
        </button>
      </div>
    </div>
  );
}
