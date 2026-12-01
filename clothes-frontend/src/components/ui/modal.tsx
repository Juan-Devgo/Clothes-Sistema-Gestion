import { useEffect, useEffectEvent, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type ModalSize = 'md' | 'lg' | 'xl' | '2xl';

const sizeClasses: Record<ModalSize, string> = {
  md: 'max-w-3xl',
  lg: 'max-w-5xl',
  xl: 'max-w-6xl',
  '2xl': 'max-w-7xl',
};

/** Modales abiertos, del de abajo al de arriba */
const openModals: symbol[] = [];

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: ModalSize;
}

export function Modal({ isOpen, onClose, title, children, size = 'md' }: ModalProps) {
  const titleId = useId();

  // Evento de efecto: un `onClose` nuevo por render no debe reordenar la pila.
  const closeTop = useEffectEvent(() => onClose());

  useEffect(() => {
    if (!isOpen) return;
    const self = Symbol('modal');
    openModals.push(self);

    // Con un modal dentro de otro, Escape cierra solo el de arriba.
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && openModals.at(-1) === self) closeTop();
    }

    document.addEventListener('keydown', handleEscape);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEscape);
      openModals.splice(openModals.indexOf(self), 1);
      if (openModals.length === 0) document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // Portal al <body>: un formulario dentro del modal no queda anidado en el
  // DOM dentro del formulario que lo abrió (HTML inválido, error de hidratación).
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Fondo decorativo: el clic es atajo de ratón; teclado cierra con Escape o el botón. */}
      <div
        data-testid="modal-backdrop"
        aria-hidden
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={`minimal-scrollbar relative m-2 max-h-[90vh] w-full overflow-auto rounded-lg bg-white shadow-xl sm:m-4 ${sizeClasses[size]}`}
      >
        <div className="flex items-center justify-between border-b border-gray-200 p-4">
          {title && (
            <h2 id={titleId} className="text-base font-semibold text-gray-800 sm:text-xl">
              {title}
            </h2>
          )}
          <button
            type="button"
            onClick={onClose}
            className="ml-auto cursor-pointer text-2xl leading-none text-gray-500 hover:text-gray-700"
            aria-label="Cerrar"
          >
            &times;
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
