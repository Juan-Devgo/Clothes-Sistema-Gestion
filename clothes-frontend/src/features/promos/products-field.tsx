import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useId, useState } from 'react';
import { FieldShell, useFieldEnabled } from '@/components/form/fields';
import { TagIcon } from '@/components/icons';
import { Truncated } from '@/components/table/cells';
import type { SearchField } from '@/components/table/data-table';
import { RecordPicker } from '@/components/table/record-picker';
import { categoriesQuery, productOptionsQuery, type ProductOption } from '@/features/products/api';
import { formatMoney } from '@/lib/format';

const columns: ColumnDef<ProductOption, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
  {
    id: 'priceMinor',
    accessorKey: 'priceMinor',
    header: 'Precio',
    cell: ({ row }) => formatMoney(row.original.priceMinor, row.original.currency),
  },
  { id: 'stock', accessorKey: 'stock', header: 'Stock' },
];

const searchFields: SearchField<ProductOption>[] = [{ id: 'name', label: 'Nombre' }];

interface ProductsFieldProps {
  value: readonly string[];
  onChange: (ids: string[]) => void;
  errors?: readonly string[];
}

/** Productos de la promoción: resumen por categoría y selector */
export function ProductsField({ value, onChange, errors }: ProductsFieldProps) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  const enabled = useFieldEnabled('productIds');
  const options = useQuery(productOptionsQuery);
  const categories = useQuery(categoriesQuery);

  const selected = (options.data ?? []).filter((product) => value.includes(product.id));
  const categoryNames = [...new Set(selected.map((product) => product.categoryCode))].map(
    (code) => categories.data?.find((category) => category.code === code)?.label ?? 'Sin categoría',
  );
  const summary = selected.length > 0 ? `${selected.length} producto(s) · ${categoryNames.join(', ')}` : null;

  return (
    <FieldShell id={id} label="Productos aplicables" name="productIds" wide errors={errors}>
      <div className="flex items-center gap-2">
        <div className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border-2 border-gray-200 px-4 py-2 text-sm">
          <TagIcon className="size-4 shrink-0 text-gray-400" />
          <span className={summary ? 'truncate text-gray-900' : 'text-gray-400'}>{summary ?? 'Selecciona los productos de la promoción'}</span>
        </div>
        <button
          id={id}
          type="button"
          aria-label="Seleccionar productos"
          disabled={!enabled}
          onClick={() => setPicking(true)}
          className="cursor-pointer rounded-lg bg-pink-100 px-4 py-2.5 text-sm font-semibold text-pink-700 hover:bg-pink-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Seleccionar
        </button>
      </div>
      <RecordPicker
        isOpen={picking}
        onClose={() => setPicking(false)}
        title="Productos de la Promoción"
        source={{ rows: options.data ?? [], isLoading: options.isPending }}
        columns={columns}
        searchFields={searchFields}
        rowName={(row) => row.name}
        initialSelected={selected}
        allowEmpty
        confirmLabel={(count) => `Confirmar (${count})`}
        onConfirm={(rows) => {
          onChange(rows.map((row) => row.id));
          setPicking(false);
        }}
      />
    </FieldShell>
  );
}
