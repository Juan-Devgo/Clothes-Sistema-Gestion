/** Indicador de carga: spinner o esqueleto de tabla */

function SkeletonBar({ className = '' }: { className?: string }) {
  return <div className={`h-4 animate-pulse rounded bg-gray-200 ${className}`} />;
}

export function TableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Cargando..." className="w-full">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className={`flex items-center gap-3 border-b border-gray-100 px-4 py-4 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}`}
        >
          <SkeletonBar className="min-w-0 flex-2" />
          <SkeletonBar className="hidden min-w-0 flex-1 sm:block" />
          <SkeletonBar className="hidden min-w-0 flex-1 md:block" />
          <SkeletonBar className="hidden w-16 shrink-0 lg:block" />
        </div>
      ))}
    </div>
  );
}

export function Spinner({ message = 'Cargando...' }: { message?: string }) {
  return (
    <div role="status" className="flex min-h-75 flex-1 items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="size-8 animate-spin rounded-full border-b-2 border-[#f37ca8]" />
        <span className="text-gray-500">{message}</span>
      </div>
    </div>
  );
}
