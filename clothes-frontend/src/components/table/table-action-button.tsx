import type { ReactNode } from 'react';
import { AddIcon, DeleteIcon, DownloadIcon, EditIcon, UploadIcon } from '@/components/icons';

type Variant = 'create' | 'upload' | 'download' | 'edit' | 'delete';

const variants: Record<Variant, { label: string; color: string; icon: ReactNode }> = {
  create: { label: 'Crear Nuevo', color: 'bg-green-700 hover:bg-green-800', icon: <AddIcon className="size-5" /> },
  upload: { label: 'Subir Datos', color: 'bg-cyan-700 hover:bg-cyan-800', icon: <UploadIcon className="size-5" /> },
  download: { label: 'Descargar Datos', color: 'bg-indigo-600 hover:bg-indigo-700', icon: <DownloadIcon className="size-5" /> },
  edit: { label: 'Editar selección', color: 'bg-blue-600 hover:bg-blue-700', icon: <EditIcon className="size-5" /> },
  delete: { label: 'Eliminar selección', color: 'bg-red-500 hover:bg-red-600', icon: <DeleteIcon className="size-5" /> },
};

interface TableActionButtonProps {
  variant: Variant;
  label?: string;
  onClick?: () => void;
  /** Apaga el botón y dice por qué al pasar por encima */
  disabledReason?: string;
}

/** Botones de la barra de una tabla, con los colores de la app anterior */
export function TableActionButton({ variant, label, onClick, disabledReason }: TableActionButtonProps) {
  const style = variants[variant];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabledReason !== undefined}
      title={disabledReason}
      className={`flex items-center justify-center gap-0.5 rounded-md px-2 py-1.5 text-xs font-semibold whitespace-nowrap text-white transition-colors md:px-3 md:text-sm ${style.color} ${
        disabledReason === undefined ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
      }`}
    >
      {style.icon}
      <span>{label ?? style.label}</span>
    </button>
  );
}
