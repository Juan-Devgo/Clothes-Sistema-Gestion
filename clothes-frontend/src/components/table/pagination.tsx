import { useId, type ReactNode } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from '@/components/icons';
import { PAGE_SIZES } from '@/lib/table-search';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function pageCountOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** `11-20 de 57` */
export function rangeLabel(page: number, pageSize: number, total: number): string {
  if (total === 0) return '0-0 de 0';
  const start = (page - 1) * pageSize + 1;
  return `${start}-${Math.min(page * pageSize, total)} de ${total}`;
}

function PageButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-pink-100 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange }: PaginationProps) {
  const selectId = useId();
  const pageCount = pageCountOf(total, pageSize);
  const isFirst = page <= 1;
  const isLast = page >= pageCount;

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-600 sm:text-sm">
      <div className="flex items-center gap-2">
        <label htmlFor={selectId}>Filas por página</label>
        <select
          id={selectId}
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
          className="cursor-pointer rounded-md border border-gray-200 bg-white px-1.5 py-1 focus:ring-2 focus:ring-pink-400 focus:outline-none"
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>

      <span className="tabular-nums">{rangeLabel(page, pageSize, total)}</span>

      <div className="flex items-center">
        <PageButton label="Primera página" disabled={isFirst} onClick={() => onPageChange(1)}>
          <ChevronsLeftIcon />
        </PageButton>
        <PageButton label="Página anterior" disabled={isFirst} onClick={() => onPageChange(page - 1)}>
          <ChevronLeftIcon />
        </PageButton>
        <PageButton label="Página siguiente" disabled={isLast} onClick={() => onPageChange(page + 1)}>
          <ChevronRightIcon />
        </PageButton>
        <PageButton label="Última página" disabled={isLast} onClick={() => onPageChange(pageCount)}>
          <ChevronsRightIcon />
        </PageButton>
      </div>
    </div>
  );
}
