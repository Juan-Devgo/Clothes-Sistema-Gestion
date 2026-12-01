import { useCallback, useMemo } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { tableSearchSchema, type TableSearch } from '@/lib/table-search';

/**
 * Estado de una tabla del servidor guardado en la URL de la ruta actual. La
 * ruta debe declarar `...tableSearchRoute` (valida la URL y la mantiene corta).
 *
 * Cambiar de página u orden agrega una entrada al historial (el botón atrás
 * vuelve a la página anterior); escribir en la búsqueda la reemplaza.
 */
export function useUrlTableSearch(): [TableSearch, (next: Partial<TableSearch>) => void] {
  const raw = useSearch({ strict: false });
  const navigate = useNavigate();

  const state = useMemo(() => tableSearchSchema.parse(raw), [raw]);

  const update = useCallback(
    (next: Partial<TableSearch>) => {
      void navigate({
        to: '.',
        // La ruta actual no se conoce aquí: el tipo de su búsqueda es la unión de todas.
        search: (prev: Record<string, unknown>): Record<string, unknown> => ({ ...tableSearchSchema.parse(prev), ...next }),
        replace: 'search' in next,
      });
    },
    [navigate],
  );

  return [state, update];
}
