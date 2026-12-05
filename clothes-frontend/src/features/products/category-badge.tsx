import { NEUTRAL_BADGE } from '@/components/table/cells';

/** Colores de categoría de la app anterior; la subcategoría usa los de su categoría */
const CATEGORY_COLORS: Record<string, string> = {
  BAGS: 'bg-lime-100 text-lime-700',
  BELTS: 'bg-teal-100 text-teal-700',
  CLOTHES: 'bg-indigo-100 text-indigo-700',
  JEWELRY: 'bg-amber-100 text-amber-700',
  OMNILIFE: 'bg-violet-100 text-violet-700',
  PERFUME: 'bg-fuchsia-100 text-fuchsia-700',
  SHOES: 'bg-orange-100 text-orange-700',
  WATCHES: 'bg-sky-100 text-sky-700',
};

interface CategoryBadgeProps {
  category: { code: string; label: string } | null;
  /** Categoría padre, para una subcategoría */
  parent?: string | null;
  fallback?: string;
}

export function CategoryBadge({ category, parent, fallback = '-' }: CategoryBadgeProps) {
  if (!category) return <span className="text-gray-400">{fallback}</span>;
  const colors = CATEGORY_COLORS[parent ?? category.code] ?? NEUTRAL_BADGE;
  return (
    <span title={category.label} className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${colors}`}>
      {category.label}
    </span>
  );
}
