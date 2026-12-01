import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { CategoryIcon } from '@/components/icons';
import { ApiError } from '@/lib/api/client';

const button =
  'mt-3 inline-block max-w-2xs cursor-pointer rounded-2xl bg-[#F7D2E0] px-4 py-1 font-semibold transition-colors duration-300 hover:bg-[#F3B3CB]';

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-gray-800">{children}</div>;
}

export function PageHeader({ title, subtitle, icon }: { title: string; subtitle?: string; icon?: ReactNode }) {
  return (
    <header className="mt-2 mb-4 ml-1 sm:ml-2">
      <div className="flex items-center gap-2">
        {icon ?? <CategoryIcon className="size-5 shrink-0 sm:size-6" />}
        <h1 className="text-xl font-bold text-gray-900 sm:text-2xl md:text-3xl">{title}</h1>
      </div>
      {subtitle && <p className="mt-1 text-xs text-gray-500 sm:text-sm">{subtitle}</p>}
    </header>
  );
}

export function NotFoundPage() {
  return (
    <Centered>
      <h1 className="text-2xl font-bold">Página no encontrada</h1>
      <p className="mt-2 text-gray-500">La dirección no existe o cambió.</p>
      <Link to="/control-panel" className={button}>
        Ir al panel de control
      </Link>
    </Centered>
  );
}

export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <Centered>
      <strong>Error cargando la página. Vuelva a intentarlo.</strong>
      {error instanceof ApiError && <p className="mt-1 text-sm text-gray-500">{error.message}</p>}
      <button
        type="button"
        className={button}
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Reintentar
      </button>
    </Centered>
  );
}
