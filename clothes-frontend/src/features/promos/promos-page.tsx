import type { ColumnDef } from '@tanstack/react-table';
import { DollarIcon } from '@/components/icons';
import { StateBadge, Truncated } from '@/components/table/cells';
import { CrudTable } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { formatDate } from '@/lib/format';
import { PageHeader } from '@/pages/status-pages';
import { formatDiscount, PROMO_STATUS_COLORS, PROMOS_EXCEL, promosApi, promoStatus, type Promo } from './api';
import { PromoForm } from './promo-form';

const columns: ColumnDef<Promo, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
  {
    id: 'discountValue',
    accessorKey: 'discountValue',
    header: 'Descuento',
    meta: { className: 'text-center' },
    cell: ({ row }) => <span className="font-semibold text-green-700 tabular-nums">{formatDiscount(row.original)}</span>,
  },
  { id: 'validFrom', accessorKey: 'validFrom', header: 'Vigente desde', cell: ({ row }) => formatDate(row.original.validFrom) },
  { id: 'validTo', accessorKey: 'validTo', header: 'Vigente hasta', cell: ({ row }) => formatDate(row.original.validTo) },
  {
    id: 'status',
    header: 'Estado',
    enableSorting: false,
    meta: { className: 'text-center' },
    cell: ({ row }) => {
      const status = promoStatus(row.original);
      return <StateBadge code={status.code} label={status.label} colors={PROMO_STATUS_COLORS} />;
    },
  },
  {
    id: 'productsCount',
    header: 'Productos',
    enableSorting: false,
    meta: { className: 'text-center', hideBelow: 'md' },
    cell: ({ row }) => row.original.productsCount,
  },
];

const searchFields: SearchField<Promo>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'description', label: 'Descripción' },
];

export function PromosPage() {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Promociones" icon={<DollarIcon className="size-6 text-green-600 sm:size-8" />} />
      <CrudTable
        resource={promosApi}
        noun="Promoción"
        newLabel="Nueva"
        columns={columns}
        searchFields={searchFields}
        rowName={(row) => row.name}
        emptyMessage="No hay promociones registradas."
        deletedMessage="¡Promoción eliminada exitosamente!"
        bulk={{ plural: 'promociones', feminine: true, edit: true, delete: true, excel: PROMOS_EXCEL }}
        Form={PromoForm}
      />
    </section>
  );
}
