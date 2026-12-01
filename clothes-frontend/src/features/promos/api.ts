import { resourceApi } from '@/lib/api/resource';
import type { ExcelSpec } from '@/lib/excel';
import { formatMoney, todayKey } from '@/lib/format';

export type DiscountType = 'percentage' | 'fixed';

export const DISCOUNT_TYPES = [
  { value: 'percentage', label: 'Porcentaje (%)' },
  { value: 'fixed', label: 'Monto fijo' },
] as const;

export interface Promo {
  id: string;
  name: string;
  description: string;
  discountType: DiscountType;
  /** `percentage`: porcentaje entero. `fixed`: unidades mínimas (COP) */
  discountValue: number;
  validFrom: string | null;
  validTo: string | null;
  productIds: string[];
  productsCount: number;
  createdAt: string;
}

export interface PromoInput {
  name: string;
  description: string;
  discountType: string;
  discountValue?: number;
  validFrom: string;
  validTo: string;
  productIds: string[];
}

export const promosApi = resourceApi<Promo, PromoInput>('/promos');

/** `25%` o `COP $20.000` */
export function formatDiscount(promo: Pick<Promo, 'discountType' | 'discountValue'>): string {
  return promo.discountType === 'percentage' ? `${promo.discountValue}%` : formatMoney(promo.discountValue, 'COP');
}

/** Estado según la vigencia, en días de Bogotá */
export function promoStatus(promo: Pick<Promo, 'validFrom' | 'validTo'>, today = todayKey()) {
  if (promo.validFrom && today < promo.validFrom) return { code: 'SCHEDULED', label: 'Programada' };
  if (promo.validTo && today > promo.validTo) return { code: 'EXPIRED', label: 'Expirada' };
  return { code: 'ACTIVE', label: 'Vigente' };
}

export const PROMO_STATUS_COLORS: Record<string, string> = {
  SCHEDULED: 'bg-yellow-100 text-yellow-800',
  EXPIRED: 'bg-red-100 text-red-800',
  ACTIVE: 'bg-green-100 text-green-800',
};

export const PROMOS_EXCEL: ExcelSpec<Promo> = {
  entity: 'Promoción',
  plural: 'promociones',
  columns: [
    { header: 'Nombre', key: 'name', width: 28 },
    { header: 'Descripción', key: 'description', width: 40 },
    { header: 'Descuento', key: 'discountValue', value: formatDiscount },
    { header: 'Vigente desde', key: 'validFrom' },
    { header: 'Vigente hasta', key: 'validTo' },
    { header: 'Productos', key: 'productsCount' },
  ],
};
