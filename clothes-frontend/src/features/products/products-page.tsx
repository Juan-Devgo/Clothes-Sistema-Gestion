import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { DescriptionIcon, TagIcon } from '@/components/icons';
import { StateBadge, Truncated } from '@/components/table/cells';
import { CrudTable, RowButton, buttonColumn } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { useHighlight } from '@/hooks/use-highlight';
import { formatMoney } from '@/lib/format';
import { STOCK_STATE_COLORS } from '@/lib/stock-states';
import { PageHeader } from '@/pages/status-pages';
import { categoriesQuery, PRODUCT_STATES, productsApi, productsExcel, subcategoriesQuery, type Product } from './api';
import { CategoryBadge } from './category-badge';
import { ProductDetailsModal } from './product-details';
import { ProductForm } from './product-form';

const columns: ColumnDef<Product, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
  {
    id: 'priceMinor',
    accessorKey: 'priceMinor',
    header: 'Precio',
    cell: ({ row }) => <span className="tabular-nums">{formatMoney(row.original.priceMinor, row.original.currency)}</span>,
  },
  { id: 'stock', accessorKey: 'stock', header: 'Stock', meta: { className: 'text-center' }, cell: ({ row }) => row.original.stock },
  {
    id: 'category',
    header: 'Categoría',
    enableSorting: false,
    meta: { className: 'text-center', hideBelow: 'md' },
    cell: ({ row }) => <CategoryBadge category={row.original.category} />,
  },
  {
    id: 'subcategory',
    header: 'Subcategoría',
    enableSorting: false,
    meta: { className: 'text-center', hideBelow: 'lg' },
    cell: ({ row }) => <CategoryBadge category={row.original.subcategory} parent={row.original.categoryCode} />,
  },
  {
    id: 'state',
    accessorKey: 'state',
    header: 'Estado',
    meta: { className: 'text-center' },
    cell: ({ row }) => <StateBadge code={row.original.state} label={PRODUCT_STATES[row.original.state]} colors={STOCK_STATE_COLORS} />,
  },
];

const searchFields: SearchField<Product>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'category', label: 'Categoría' },
  { id: 'subcategory', label: 'Subcategoría' },
];

/** Mensajes de la app anterior al retirar o reactivar */
function stateMessage(product: Product): string {
  if (product.state === 'RETIRED') return 'Producto retirado exitosamente.';
  return `Producto reactivado (${product.state === 'STOCK' ? 'En stock' : 'Sin stock'}) exitosamente.`;
}

function RetireSwitch({ product, disabled, onToggle }: { product: Product; disabled: boolean; onToggle: () => void }) {
  const active = product.state !== 'RETIRED';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={active ? `Desactivar ${product.name}` : `Activar ${product.name}`}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        active ? 'bg-green-500' : 'bg-gray-300'
      }`}
    >
      <span className={`inline-block size-4 rounded-full bg-white shadow transition-transform ${active ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  );
}

export function ProductsPage() {
  const queryClient = useQueryClient();
  const [details, setDetails] = useState<Product | null>(null);
  const [highlighted, highlight] = useHighlight();
  const categories = useQuery(categoriesQuery);
  const subcategories = useQuery(subcategoriesQuery);
  const excel = useMemo(() => productsExcel(categories.data ?? [], subcategories.data ?? []), [categories.data, subcategories.data]);

  const toggle = useMutation({
    mutationFn: (product: Product) => (product.state === 'RETIRED' ? productsApi.reactivate(product.id) : productsApi.retire(product.id)),
    onSuccess: (product) => {
      toast.success(stateMessage(product));
      highlight([product.id]);
      void queryClient.invalidateQueries({ queryKey: productsApi.key });
    },
  });

  const rowActions = useMemo<ColumnDef<Product, any>[]>(
    () => [
      buttonColumn<Product>('retire', 'Retirado / Activo', (row) => (
        <RetireSwitch product={row} disabled={toggle.isPending} onToggle={() => toggle.mutate(row)} />
      )),
      buttonColumn<Product>('details', 'Detalles', (row) => (
        <RowButton label={`Ver detalles de ${row.name}`} color="bg-gray-500 hover:bg-gray-700" onClick={() => setDetails(row)}>
          <DescriptionIcon className="size-5" />
        </RowButton>
      )),
    ],
    [toggle],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Productos" icon={<TagIcon className="size-6 text-amber-600 sm:size-8" />} />
      <CrudTable
        resource={productsApi}
        noun="Producto"
        columns={columns}
        searchFields={searchFields}
        rowName={(row) => row.name}
        emptyMessage="No hay productos registrados."
        deletedMessage="¡Producto eliminado exitosamente!"
        deleteWarning={(row) => (row.promosCount > 0 ? `Se quitará de sus ${row.promosCount} promociones.` : undefined)}
        rowActions={rowActions}
        onRowClick={setDetails}
        highlightedRowIds={highlighted}
        modalSize="lg"
        bulk={{
          plural: 'productos',
          edit: true,
          delete: true,
          excel,
          upload: true,
          deleteWarning: () => 'No se puede eliminar un producto con ventas registradas.',
        }}
        Form={ProductForm}
      />
      <ProductDetailsModal product={details} onClose={() => setDetails(null)} />
    </section>
  );
}
