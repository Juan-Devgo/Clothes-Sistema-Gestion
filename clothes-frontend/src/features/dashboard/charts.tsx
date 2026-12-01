import { useState } from 'react';
import { formatNumber } from '@/lib/format';
import { bucketLabel, type TrendPoint } from './api';

/**
 * Gráficos del panel, en HTML y CSS (sin canvas): una sola serie por gráfico,
 * así que un solo tono, el rosa de la marca, validado contra el fondo blanco.
 * Los valores y nombres van en los colores de texto, nunca en el de la serie.
 */
const SERIES = 'bg-[#d9437a]';

/** Una de cada tantas etiquetas del eje: el primero, el último y unos pocos en medio */
function showsTick(index: number, total: number): boolean {
  if (total <= 8) return true;
  const step = Math.ceil(total / 6);
  return index === total - 1 || (index % step === 0 && total - 1 - index >= step / 2);
}

interface TrendChartProps {
  title: string;
  points: readonly TrendPoint[];
  money: (minor: number) => string;
}

/** Ingresos por cubeta en columnas; al pasar el mouse, el detalle de cada una */
export function TrendChart({ title, points, money }: TrendChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...points.map((point) => point.revenueMinor));
  const hovered = active === null ? null : points[active];

  return (
    <div className="relative">
      <div className="flex justify-between text-[11px] text-gray-500 tabular-nums" aria-hidden="true">
        <span>{money(max)}</span>
      </div>
      {/* Las columnas son de mentiras para el lector de pantalla: la tabla de abajo dice lo mismo */}
      <div className="relative mt-1 flex h-48 items-end gap-0.5 border-b border-gray-300" aria-hidden="true">
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-gray-200" />
        {points.map((point, index) => (
          <div
            key={point.bucket}
            data-testid={`trend-bar-${point.bucket}`}
            className="group flex h-full min-w-0 flex-1 items-end"
            onMouseEnter={() => setActive(index)}
            onMouseLeave={() => setActive(null)}
          >
            <div
              className={`w-full rounded-t-[4px] ${SERIES} transition-opacity ${active !== null && active !== index ? 'opacity-50' : ''}`}
              style={{ height: max > 0 ? `${(point.revenueMinor / max) * 100}%` : 0 }}
            />
          </div>
        ))}
      </div>
      {hovered && active !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-6 z-10 -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs whitespace-nowrap shadow-lg"
          style={{ left: `${((active + 0.5) / points.length) * 100}%` }}
        >
          <p className="font-semibold text-gray-900">{bucketLabel(hovered.bucket)}</p>
          <p className="text-gray-700 tabular-nums">{money(hovered.revenueMinor)}</p>
          <p className="text-gray-500">{`${formatNumber(hovered.count)} ${hovered.count === 1 ? 'venta' : 'ventas'}`}</p>
        </div>
      )}
      <div className="mt-1 flex gap-0.5 text-[11px] text-gray-500" aria-hidden="true">
        {points.map((point, index) => (
          <span key={point.bucket} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
            {showsTick(index, points.length) ? bucketLabel(point.bucket) : ''}
          </span>
        ))}
      </div>
      <table className="sr-only" aria-label={title}>
        <thead>
          <tr>
            <th scope="col">Periodo</th>
            <th scope="col">Ingresos</th>
            <th scope="col">Ventas</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.bucket}>
              <th scope="row">{bucketLabel(point.bucket)}</th>
              <td>{money(point.revenueMinor)}</td>
              <td>{point.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** Lo que se lee al lado de la barra; por defecto, el número */
  display?: string;
}

/**
 * Barras horizontales con nombre y valor escritos: reemplazan las donas de la
 * app anterior, que obligaban a leer el tamaño por el color de la leyenda.
 */
export function BarList({ items, empty }: { items: readonly BarItem[]; empty: string }) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) return <EmptyNote text={empty} />;
  const max = Math.max(...items.map((item) => item.value));

  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item) => {
        const share = Math.round((item.value / total) * 100);
        return (
          <li key={item.key} title={`${item.label}: ${share} % del total`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-gray-700">{item.label}</span>
              <span className="shrink-0 font-semibold text-gray-900 tabular-nums">{item.display ?? formatNumber(item.value)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-gray-100">
              <div className={`h-2 rounded-full ${SERIES}`} style={{ width: `${(item.value / max) * 100}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function EmptyNote({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-gray-400">{text}</p>;
}
