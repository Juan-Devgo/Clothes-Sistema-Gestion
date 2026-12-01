import { StateBadge } from '@/components/table/cells';
import { ImageIcon } from '@/components/icons';
import { Modal } from '@/components/ui/modal';
import { formatMoney } from '@/lib/format';
import { STOCK_STATE_COLORS } from '@/lib/stock-states';
import { PRODUCT_STATES, type Product } from './api';
import { CategoryBadge } from './category-badge';

function Details({ product }: { product: Product }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold text-gray-900">{product.name}</h3>
          <p className="text-sm text-gray-500">
            {formatMoney(product.priceMinor, product.currency)} · {product.stock} en stock
          </p>
        </div>
        <StateBadge code={product.state} label={PRODUCT_STATES[product.state]} colors={STOCK_STATE_COLORS} />
      </div>
      <div className="flex flex-wrap gap-2">
        <CategoryBadge category={product.category} fallback="Sin categoría" />
        <CategoryBadge category={product.subcategory} parent={product.categoryCode} fallback="Sin subcategoría" />
      </div>
      <div className="flex aspect-square max-h-80 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50 text-gray-300">
        {product.photoUrl ? (
          <img src={product.photoUrl} alt={product.name} className="size-full object-contain" />
        ) : (
          <ImageIcon className="size-16" />
        )}
      </div>
      <div className="rounded-lg bg-gray-50 p-4">
        <h4 className="mb-1 text-sm font-medium text-gray-800">Descripción</h4>
        <p className="text-gray-700">{product.description || 'Sin descripción.'}</p>
      </div>
    </div>
  );
}

export function ProductDetailsModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  return (
    <Modal isOpen={product !== null} onClose={onClose} title="Detalles del Producto">
      {product && <Details product={product} />}
    </Modal>
  );
}
