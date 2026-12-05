import { Dash, StateBadge } from '@/components/table/cells';
import type { CatalogEntry } from '@/lib/api/catalog';
import { labelOf, PAYMENT_METHOD_COLORS } from './api';

/** Método con su color; una venta sin método muestra un guion */
export function MethodBadge({ methods, code }: { methods: readonly CatalogEntry[] | undefined; code: string | null }) {
  if (code === null) return <Dash />;
  return <StateBadge code={code} label={labelOf(methods, code)} colors={PAYMENT_METHOD_COLORS} />;
}
