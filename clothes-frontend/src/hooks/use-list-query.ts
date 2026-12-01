import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Query } from '@/lib/api/client';
import type { Paginated } from '@/lib/api/types';
import { toListQuery, type TableSearch } from '@/lib/table-search';

/**
 * Listado paginado del servidor para una tabla. Mantiene la página anterior en
 * pantalla mientras llega la nueva (`isPlaceholderData`).
 *
 * ```ts
 * const [search, setSearch] = useUrlTableSearch();
 * const list = useListQuery(['customers'], (query, signal) => api.get('/customers', { query, signal }), search);
 * <DataTable data={list.data?.data ?? []} isLoading={list.isPending} isFetching={list.isFetching}
 *   server={{ total: list.data?.total ?? 0, state: search, onChange: setSearch }} … />
 * ```
 */
export function useListQuery<T>(
  key: readonly unknown[],
  fetchPage: (query: Query, signal: AbortSignal) => Promise<Paginated<T>>,
  search: TableSearch,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const query = toListQuery(search);
  return useQuery({
    queryKey: [...key, 'list', query],
    queryFn: ({ signal }) => fetchPage(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}
