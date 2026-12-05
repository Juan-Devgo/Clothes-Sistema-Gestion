import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useId, useState } from 'react';
import { FieldShell } from '@/components/form/fields';
import { CartIcon, ChevronDownIcon } from '@/components/icons';
import { StateBadge, Truncated } from '@/components/table/cells';
import type { SearchField } from '@/components/table/data-table';
import { RecordPicker } from '@/components/table/record-picker';
import { productOptionsQuery, type ProductOption } from '@/features/products/api';
import type { CatalogEntry } from '@/lib/api/catalog';
import { formatMoney } from '@/lib/format';
import { labelOf, SALE_STATE_COLORS, type DetailState, type SaleDetail, type SaleState } from './api';

/** Un producto de la venta mientras se edita */
export interface SaleItem {
  /** Id del detalle si ya estaba vendido; si no, `new-<producto>` */
  key: string;
  id?: string;
  productId: string;
  name: string;
  quantity: number;
  state: DetailState;
  listPriceMinor: number;
  unitPriceMinor: number;
}

export const itemsTotal = (items: readonly SaleItem[]) => items.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);

export const itemOfDetail = (detail: SaleDetail): SaleItem => ({
  key: detail.id,
  id: detail.id,
  productId: detail.productId,
  name: detail.productName,
  quantity: detail.quantity,
  state: detail.state,
  listPriceMinor: detail.listPriceMinor,
  unitPriceMinor: detail.unitPriceMinor,
});

/** Producto nuevo: precio con la promoción vigente hoy */
const itemOfOption = (product: ProductOption): SaleItem => ({
  key: `new-${product.id}`,
  productId: product.id,
  name: product.name,
  quantity: 1,
  state: 'PAID',
  listPriceMinor: product.pricing.basePrice,
  unitPriceMinor: product.pricing.finalPrice,
});

const COP = (minor: number) => formatMoney(minor, 'COP');

function Price({ list, unit }: { list: number; unit: number }) {
  if (unit >= list) return <span className="tabular-nums">{COP(unit)}</span>;
  return (
    <span className="flex flex-col tabular-nums" title={`Precio de lista: ${COP(list)}`}>
      <span className="font-semibold text-green-700">{COP(unit)}</span>
      <span className="text-xs text-gray-400 line-through">{COP(list)}</span>
    </span>
  );
}

const pickerColumns: ColumnDef<ProductOption, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} width="max-w-48" /> },
  {
    id: 'price',
    header: 'Precio',
    enableSorting: false,
    cell: ({ row }) => <Price list={row.original.pricing.basePrice} unit={row.original.pricing.finalPrice} />,
  },
  { id: 'stock', accessorKey: 'stock', header: 'Stock' },
];

const pickerSearch: SearchField<ProductOption>[] = [{ id: 'name', label: 'Nombre' }];

const sellable = (product: ProductOption) => product.state === 'STOCK' && product.stock > 0;

interface SaleItemsFieldProps {
  items: readonly SaleItem[];
  onChange: (items: SaleItem[]) => void;
  /** `COMBINED`: cada producto elige su estado; si no, todos llevan el de la venta */
  saleState: SaleState;
  /** Estados de un producto (sin `COMBINED`) */
  states: readonly CatalogEntry[];
  errors?: readonly string[];
}

/**
 * Productos de la venta: el selector ocupa una columna (al lado del cliente) y
 * la tabla de cantidades, estados y subtotales va debajo a lo ancho y se puede
 * plegar.
 */
export function SaleItemsField({ items, onChange, saleState, states, errors }: SaleItemsFieldProps) {
  const id = useId();
  const listId = useId();
  const [picking, setPicking] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const options = useQuery(productOptionsQuery);
  const all = options.data ?? [];
  const chosenIds = new Set(items.map((item) => item.productId));
  const combined = saleState === 'COMBINED';

  function confirm(rows: ProductOption[]) {
    const picked = new Set(rows.map((row) => row.id));
    const known = new Set(all.map((product) => product.id));
    // Lo vendido de un producto que ya no está a la venta no aparece en el selector: se conserva
    const kept = items.filter((item) => picked.has(item.productId) || !known.has(item.productId));
    const keptIds = new Set(kept.map((item) => item.productId));
    onChange([...kept, ...rows.filter((row) => !keptIds.has(row.id)).map(itemOfOption)]);
    setPicking(false);
    setExpanded(true);
  }

  const change = (key: string, patch: Partial<SaleItem>) =>
    onChange(items.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const summary = 'flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border-2 border-gray-200 px-4 py-2 text-sm';

  return (
    <>
      <FieldShell id={id} label="Productos" name="items" required errors={errors}>
        <div className="flex items-center gap-2">
          <div className={summary}>
            <CartIcon className="size-4 shrink-0 text-gray-400" />
            <span className={`truncate ${items.length > 0 ? 'text-gray-900' : 'text-gray-400'}`}>
              {items.length > 0 ? `${items.length} producto(s)` : 'Selecciona productos'}
            </span>
          </div>
          <button
            id={id}
            type="button"
            aria-label="Seleccionar productos"
            onClick={() => setPicking(true)}
            className="shrink-0 cursor-pointer rounded-lg bg-pink-100 px-4 py-2.5 text-sm font-semibold text-pink-700 hover:bg-pink-200"
          >
            Buscar
          </button>
        </div>
      </FieldShell>
      {items.length > 0 && (
        <div className="-mt-2 overflow-hidden rounded-lg border border-gray-200 md:col-span-2">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((value) => !value)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 bg-gray-50 px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            <span>Lista de productos ({items.length})</span>
            <span className="flex items-center gap-1 text-xs text-gray-500">
              {expanded ? 'Ocultar' : 'Mostrar'}
              <ChevronDownIcon className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
            </span>
          </button>
          {expanded && (
            <div id={listId} className="overflow-x-auto border-t border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Producto</th>
                    <th className="px-3 py-2">Cantidad</th>
                    <th className="px-3 py-2 text-center">Estado</th>
                    <th className="px-3 py-2">Precio</th>
                    <th className="px-3 py-2">Subtotal</th>
                    <th className="px-3 py-2">
                      <span className="sr-only">Quitar</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((item) => (
                    <tr key={item.key}>
                      <td className="px-3 py-2">
                        <Truncated text={item.name} width="max-w-40" />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          aria-label={`Cantidad de ${item.name}`}
                          min={1}
                          step={1}
                          value={item.quantity}
                          onChange={(event) => change(item.key, { quantity: Math.trunc(Number(event.target.value) || 0) })}
                          className="w-20 rounded-md border border-gray-300 px-2 py-1"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        {combined ? (
                          <select
                            aria-label={`Estado de ${item.name}`}
                            value={item.state}
                            onChange={(event) => change(item.key, { state: event.target.value as DetailState })}
                            className="cursor-pointer rounded-md border border-gray-300 px-2 py-1 text-xs"
                          >
                            {states.map((state) => (
                              <option key={state.code} value={state.code}>
                                {state.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <StateBadge code={saleState} label={labelOf(states, saleState)} colors={SALE_STATE_COLORS} />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Price list={item.listPriceMinor} unit={item.unitPriceMinor} />
                      </td>
                      <td className="px-3 py-2 tabular-nums">{COP(item.unitPriceMinor * item.quantity)}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          aria-label={`Quitar ${item.name}`}
                          onClick={() => onChange(items.filter((other) => other.key !== item.key))}
                          className="cursor-pointer text-lg leading-none text-gray-500 hover:text-gray-700"
                        >
                          &times;
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <RecordPicker
        isOpen={picking}
        onClose={() => setPicking(false)}
        title="Seleccionar Productos"
        source={{ rows: all.filter((product) => sellable(product) || chosenIds.has(product.id)), isLoading: options.isPending }}
        columns={pickerColumns}
        searchFields={pickerSearch}
        rowName={(row) => row.name}
        initialSelected={all.filter((product) => chosenIds.has(product.id))}
        confirmLabel={(count) => `Confirmar (${count})`}
        onConfirm={confirm}
      />
    </>
  );
}
