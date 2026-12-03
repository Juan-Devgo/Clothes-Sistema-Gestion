import { useContext, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { BulkFieldsContext } from '@/components/form/fields';
import { CameraIcon, ImageIcon, RemoveIcon } from '@/components/icons';
import { FormError } from '@/components/ui/form-error';
import { MAX_PHOTO_BYTES, MAX_PHOTO_MEGABYTES } from './api';
import { CameraModal } from './camera-modal';

/** Qué hacer con la foto al guardar */
export type PhotoChange = { kind: 'keep' } | { kind: 'set'; file: File } | { kind: 'remove' };

export const KEEP_PHOTO: PhotoChange = { kind: 'keep' };

interface PhotoFieldProps {
  /** Foto guardada (al editar) */
  currentUrl: string | null;
  alt: string;
  value: PhotoChange;
  onChange: (change: PhotoChange) => void;
  errors?: readonly string[];
}

function checkPhoto(file: File): string | null {
  if (!file.type.startsWith('image/')) return 'El archivo debe ser una imagen (JPG, PNG, WebP).';
  if (file.size > MAX_PHOTO_BYTES) return `La imagen no debe superar los ${MAX_PHOTO_MEGABYTES}MB`;
  return null;
}

const button =
  'flex cursor-pointer items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

/** Foto del producto: subir, tomar con la cámara o quitar. No aplica a la edición masiva. */
export function PhotoField({ currentUrl, alt, value, onChange, errors }: PhotoFieldProps) {
  const bulk = useContext(BulkFieldsContext);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const preview = useMemo(() => (value.kind === 'set' ? URL.createObjectURL(value.file) : null), [value]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  if (bulk) return null;

  function choose(file: File) {
    const problem = checkPhoto(file);
    setError(problem);
    if (!problem) onChange({ kind: 'set', file });
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) choose(file);
  }

  const showsCurrent = value.kind === 'keep' && currentUrl;
  return (
    <div className="flex flex-col md:col-span-2">
      <span className="mb-1.5 text-sm font-medium text-gray-600">Foto del producto</span>
      <div className="flex flex-col items-center gap-3 sm:flex-row">
        <div className="flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-gray-300">
          {preview && <img src={preview} alt="Vista previa" className="size-full object-cover" />}
          {showsCurrent && <img src={currentUrl} alt={alt} className="size-full object-cover" />}
          {!preview && !showsCurrent && <ImageIcon className="size-10" />}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          <input ref={input} type="file" accept="image/*" aria-label="Foto del producto" className="hidden" onChange={handleFile} />
          <button type="button" className={button} onClick={() => input.current?.click()}>
            <ImageIcon className="size-4" />
            Subir imagen
          </button>
          <button type="button" className={button} onClick={() => setCameraOpen(true)}>
            <CameraIcon className="size-4" />
            Tomar foto
          </button>
          {(preview || showsCurrent) && (
            <button
              type="button"
              className={`${button} text-red-600`}
              onClick={() => onChange(currentUrl ? { kind: 'remove' } : KEEP_PHOTO)}
            >
              <RemoveIcon className="size-4" />
              Quitar foto
            </button>
          )}
          <p className="w-full text-xs text-gray-400">JPG, PNG o WebP. Máximo {MAX_PHOTO_MEGABYTES}MB.</p>
        </div>
      </div>
      {error && <FormError errors={[error]} />}
      <FormError errors={errors} />
      <CameraModal isOpen={cameraOpen} onClose={() => setCameraOpen(false)} onConfirm={choose} />
    </div>
  );
}
