import { useQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useId, useState, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/fallback';
import { errorMessage } from '@/lib/query-client';
import { formatDate, formatDayMonth, formatMoney, formatNumber } from '@/lib/format';
import { PageHeader } from '@/pages/status-pages';
import { DASHBOARD_RANGES, dashboardQuery, revenueDelta, type DashboardData, type DashboardRange, type UpcomingItem } from './api';
import { BarList, EmptyNote, TrendChart } from './charts';

const route = getRouteApi('/control-panel/');

const SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'productos', label: 'Productos' },
  { id: 'cuentas', label: 'Cuentas' },
  { id: 'promos', label: 'Promos' },
  { id: 'eventos', label: 'Eventos' },
  { id: 'proveedores', label: 'Proveedores e Insumos' },
] as const;

const control = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:border-[#d9437a] focus:outline-none disabled:opacity-60';

// ─── Piezas ───────────────────────────────────────────────────────────────────

function Kpi({ label, value, hint, delta }: { label: string; value: string; hint?: string; delta?: ReturnType<typeof revenueDelta> }) {
  const tone = { up: 'text-green-700', down: 'text-red-700', flat: 'text-gray-500' };
  const arrow = { up: '▲', down: '▼', flat: '■' };
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4">
      <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">{label}</p>
      <p className="mt-1 truncate text-xl font-bold text-gray-900 tabular-nums sm:text-2xl">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
        {delta && (
          <span className={`font-semibold ${tone[delta.trend]}`}>
            <span aria-hidden="true">{arrow[delta.trend]} </span>
            {delta.text}
          </span>
        )}
        {hint && <span className="text-gray-500">{hint}</span>}
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-gray-800">{title}</h3>
      {children}
    </div>
  );
}

function Section({ id, title, kpis, children }: { id: string; title: string; kpis: ReactNode; children?: ReactNode }) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-4">
      <h2 id={headingId} className="mb-3 ml-1 text-lg font-bold text-gray-900">
        {title}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{kpis}</div>
      {children && <div className="mt-4 grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2">{children}</div>}
    </section>
  );
}

interface Row {
  id: string;
  title: string;
  subtitle?: string | null;
  aside: ReactNode;
}

function RowList({ rows, empty }: { rows: readonly Row[]; empty: string }) {
  if (rows.length === 0) return <EmptyNote text={empty} />;
  return (
    <ul className="divide-y divide-gray-100">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-gray-800">{row.title}</p>
            {row.subtitle && <p className="text-xs text-gray-500">{row.subtitle}</p>}
          </div>
          <div className="shrink-0 text-right text-sm">{row.aside}</div>
        </li>
      ))}
    </ul>
  );
}

const validity = (item: UpcomingItem) => `${formatDate(item.validFrom)} – ${formatDate(item.validTo)}`;

const upcomingRows = (items: readonly UpcomingItem[]): Row[] =>
  items.map((item) => ({ id: item.id, title: item.name, aside: <span className="text-xs text-gray-500">{validity(item)}</span> }));

// ─── Controles ────────────────────────────────────────────────────────────────

/** Umbral que se escribe libre y se aplica al salir del campo o con Enter */
function ThresholdInput({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (value: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [applied, setApplied] = useState(value);
  // Cambió por la URL (atrás/adelante): el borrador sigue al valor vigente
  if (applied !== value) {
    setApplied(value);
    setDraft(String(value));
  }

  function commit() {
    const next = Number(draft);
    if (draft.trim() !== '' && Number.isInteger(next) && next >= 0) {
      if (next !== value) onCommit(next);
    } else {
      setDraft(String(value));
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium tracking-wide text-gray-500 uppercase">
        Umbral stock bajo
      </label>
      <input
        id={id}
        type="number"
        min={0}
        step={1}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        className={`${control} w-28`}
      />
    </div>
  );
}

function CalculateButton({ isFetching, onClick, large = false, className = '' }: { isFetching: boolean; onClick: () => void; large?: boolean; className?: string }) {
  const size = large ? 'px-6 py-3 text-base' : 'px-4 py-2 text-sm';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isFetching}
      className={`${className} ${size} cursor-pointer rounded-2xl bg-[#F7D2E0] font-semibold text-gray-800 hover:bg-[#F3B3CB] disabled:cursor-wait disabled:opacity-60`}
    >
      {isFetching ? 'Calculando...' : 'Calcular indicadores'}
    </button>
  );
}

/** Sin `onCalculate` no hay botón en la barra: el panel vacío lo muestra en el centro */
function Controls({ currencies, isFetching, onCalculate }: { currencies: readonly string[]; isFetching: boolean; onCalculate?: () => void }) {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const rangeId = useId();
  const currencyId = useId();
  const update = (patch: Partial<typeof search>) => void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-100 bg-white p-3 shadow-sm sm:gap-4 sm:p-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={rangeId} className="text-xs font-medium tracking-wide text-gray-500 uppercase">
          Rango
        </label>
        <select id={rangeId} value={search.range} onChange={(event) => update({ range: event.target.value as DashboardRange })} className={control}>
          {Object.entries(DASHBOARD_RANGES).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={currencyId} className="text-xs font-medium tracking-wide text-gray-500 uppercase">
          Moneda
        </label>
        {/* Solo COP habilitado: el selector queda para cuando vuelva USD */}
        <select id={currencyId} value={search.currency} disabled={currencies.length <= 1} className={control} onChange={() => undefined}>
          {currencies.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>
      <ThresholdInput value={search.stockLow} disabled={false} onCommit={(stockLow) => update({ stockLow })} />
      {onCalculate && <CalculateButton isFetching={isFetching} onClick={onCalculate} className="ml-auto" />}
    </div>
  );
}

function SectionNav() {
  return (
    <nav aria-label="Secciones del panel" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
      {SECTIONS.map((section) => (
        <button
          key={section.id}
          type="button"
          onClick={() => document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="shrink-0 cursor-pointer rounded-full bg-[#F7D2E0] px-3 py-1 text-xs font-semibold text-gray-800 hover:bg-[#F3B3CB]"
        >
          {section.label}
        </button>
      ))}
    </nav>
  );
}

// ─── Secciones ────────────────────────────────────────────────────────────────

function Sections({ data }: { data: DashboardData }) {
  const { params, kpis, sales, customers, products, accounts, promos, events, suppliers } = data;
  const money = (minor: number) => formatMoney(minor, params.currency);
  const rangeLabel = DASHBOARD_RANGES[params.range];
  const counted = (rows: readonly { code: string; label: string; count: number }[]) =>
    rows.map((row) => ({ key: row.code, label: row.label, value: row.count }));

  return (
    <>
      <Section
        id="general"
        title="Vista general"
        kpis={
          <>
            <Kpi
              label="Ingresos"
              value={money(kpis.revenueMinor.current)}
              delta={revenueDelta(kpis.revenueMinor.current, kpis.revenueMinor.previous)}
              hint={`vs anterior ${money(kpis.revenueMinor.previous)}`}
            />
            <Kpi label="Saldo pendiente" value={money(kpis.pendingBalanceMinor)} hint="cuentas por cobrar" />
            <Kpi label="Clientes" value={formatNumber(kpis.activeCustomers)} hint={`${customers.newInRange} nuevos en rango`} />
            <Kpi label="Unidades en stock" value={formatNumber(kpis.stockUnits)} hint={`${products.outOfStockCount} agotados`} />
            <Kpi label="Promos activas" value={formatNumber(kpis.activePromos)} hint={`${promos.upcoming} próximas`} />
            <Kpi label="Eventos activos" value={formatNumber(kpis.activeEvents)} hint={`${events.upcoming} próximos`} />
          </>
        }
      >
        <Card title={`Tendencia de ventas — ${rangeLabel}`}>
          {/* El backend completa las cubetas vacías: sin ingresos, todas valen 0 */}
          {sales.trend.every((point) => point.revenueMinor === 0) ? (
            <EmptyNote text="Sin ingresos en el rango." />
          ) : (
            <TrendChart title={`Tendencia de ventas — ${rangeLabel}`} points={sales.trend} money={money} />
          )}
        </Card>
        <Card title="Estado de cuentas">
          <BarList items={counted(accounts.byState)} empty="Sin cuentas registradas." />
        </Card>
        <Card title="Top 5 productos vendidos">
          <RowList
            empty="Sin ventas en el rango."
            rows={sales.topProducts.map((product) => ({
              id: product.id,
              title: product.name,
              subtitle: product.category,
              aside: (
                <>
                  <p className="font-semibold text-gray-900">{formatNumber(product.quantity)} u.</p>
                  <p className="text-xs text-gray-600 tabular-nums">{money(product.revenueMinor)}</p>
                </>
              ),
            }))}
          />
        </Card>
        <Card title={`Stock bajo (≤ ${params.stockLowThreshold})`}>
          <RowList
            empty="Todo el inventario está por encima del umbral."
            rows={products.lowStock.map((product) => ({
              id: product.id,
              title: product.name,
              subtitle: product.category,
              aside: (
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${product.stock === 0 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                  {product.stock === 0 ? 'Agotado' : `${product.stock} u.`}
                </span>
              ),
            }))}
          />
        </Card>
      </Section>

      <Section
        id="ventas"
        title="Ventas"
        kpis={
          <>
            <Kpi label="Hoy" value={money(sales.todayRevenueMinor)} />
            <Kpi label="Últimos 7 días" value={money(sales.weekRevenueMinor)} />
            <Kpi label="Últimos 30 días" value={money(sales.monthRevenueMinor)} />
            <Kpi label="Ticket promedio" value={money(sales.avgTicketMinor)} hint={`${sales.totalCount} ventas en ${rangeLabel.toLowerCase()}`} />
          </>
        }
      >
        <Card title="Ingresos por método de pago">
          <BarList
            empty="Sin ventas en el rango."
            items={sales.byMethod.map((row) => ({ key: row.code ?? 'none', label: row.label, value: row.revenueMinor, display: money(row.revenueMinor) }))}
          />
        </Card>
        <Card title="Ventas por estado">
          <BarList items={counted(sales.byState)} empty="Sin ventas en el rango." />
        </Card>
      </Section>

      <Section
        id="clientes"
        title="Clientes"
        kpis={
          <>
            <Kpi label="Total" value={formatNumber(customers.total)} />
            <Kpi label="Nuevos en rango" value={formatNumber(customers.newInRange)} />
            <Kpi label="Con cuenta abierta" value={formatNumber(customers.withOpenAccount)} hint="con saldo pendiente" />
            <Kpi label="Con eventos" value={formatNumber(customers.withEvents)} />
          </>
        }
      >
        <Card title="Distribución por edad">
          <BarList
            empty="Sin fechas de nacimiento registradas."
            items={customers.ageDistribution.map((row) => ({ key: row.label, label: `${row.label} años`, value: row.count }))}
          />
        </Card>
        <Card title="Cumpleaños este mes">
          <RowList
            empty="Sin cumpleaños registrados este mes."
            rows={customers.upcomingBirthdays.map((birthday) => ({
              id: birthday.id,
              title: birthday.fullName,
              subtitle: formatDayMonth(birthday.birthdate),
              aside: <span className="font-semibold text-gray-800">{birthday.age} años</span>,
            }))}
          />
        </Card>
      </Section>

      <Section
        id="productos"
        title="Productos"
        kpis={
          <>
            <Kpi label="SKUs totales" value={formatNumber(products.total)} />
            <Kpi label="Valor de inventario" value={money(products.inventoryValueMinor)} hint="precio × stock" />
            <Kpi label="Unidades en stock" value={formatNumber(kpis.stockUnits)} />
            <Kpi label="Agotados" value={formatNumber(products.outOfStockCount)} />
          </>
        }
      >
        <Card title="Productos por categoría">
          <BarList
            empty="Sin productos registrados."
            items={products.byCategory.map((row) => ({ key: row.label ?? '', label: row.label ?? 'Sin categoría', value: row.count }))}
          />
        </Card>
        <Card title="Productos por estado">
          <BarList items={counted(products.byState)} empty="Sin productos registrados." />
        </Card>
      </Section>

      <Section
        id="cuentas"
        title="Cuentas"
        kpis={
          <>
            <Kpi label="Saldo total deudor" value={money(accounts.totalDebtMinor)} />
            <Kpi label="Pagos en rango" value={money(accounts.paymentsInRangeMinor)} hint={`${accounts.paymentsCount} transacciones`} />
            <Kpi label="Productos fiados" value={formatNumber(accounts.productsInAccount)} hint="cargados a una cuenta" />
            <Kpi label="Productos pagados" value={formatNumber(accounts.productsSold)} hint="salieron pagos con su venta" />
          </>
        }
      >
        <Card title="Cuentas por estado">
          <BarList items={counted(accounts.byState)} empty="Sin cuentas registradas." />
        </Card>
        <Card title="Composición de movimientos">
          <BarList
            empty="Sin productos vendidos."
            items={[
              { key: 'account', label: 'Productos fiados', value: accounts.productsInAccount },
              { key: 'sold', label: 'Productos pagados', value: accounts.productsSold },
            ]}
          />
        </Card>
      </Section>

      <Section
        id="promos"
        title="Promociones"
        kpis={
          <>
            <Kpi label="Activas" value={formatNumber(promos.active)} />
            <Kpi label="Próximas" value={formatNumber(promos.upcoming)} />
            <Kpi label="Expiradas" value={formatNumber(promos.expired)} />
            <Kpi label="Productos cubiertos" value={formatNumber(promos.productsCovered)} hint="por promos vigentes" />
          </>
        }
      >
        <Card title="Descuentos promedio (promos vigentes)">
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-gray-50 p-3">
              <dt className="text-xs text-gray-500 uppercase">Porcentaje</dt>
              <dd className="text-xl font-bold text-gray-900 tabular-nums">{`${promos.avgDiscountPercentage.toFixed(1).replace('.', ',')} %`}</dd>
            </div>
            <div className="rounded-lg bg-gray-50 p-3">
              <dt className="text-xs text-gray-500 uppercase">Fijo</dt>
              <dd className="text-xl font-bold text-gray-900 tabular-nums">{money(promos.avgDiscountFixedMinor)}</dd>
            </div>
          </dl>
        </Card>
        <Card title="Promos vigentes y próximas">
          <RowList rows={upcomingRows(promos.upcomingList)} empty="Sin promos vigentes ni próximas." />
        </Card>
      </Section>

      <Section
        id="eventos"
        title="Eventos"
        kpis={
          <>
            <Kpi label="Activos" value={formatNumber(events.active)} />
            <Kpi label="Próximos" value={formatNumber(events.upcoming)} />
            <Kpi label="Clientes invitados" value={formatNumber(events.customersInvited)} />
            <Kpi label="Productos vinculados" value={formatNumber(events.productsLinked)} />
          </>
        }
      >
        <Card title="Eventos vigentes y próximos">
          <RowList rows={upcomingRows(events.upcomingList)} empty="Sin eventos vigentes ni próximos." />
        </Card>
      </Section>

      <Section
        id="proveedores"
        title="Proveedores e Insumos"
        kpis={
          <>
            <Kpi label="Proveedores" value={formatNumber(suppliers.total)} />
            <Kpi label="Insumos totales" value={formatNumber(suppliers.totalSupplies)} />
            <Kpi label="Insumos con stock bajo" value={formatNumber(suppliers.lowStockSupplies)} hint={`umbral: ${params.stockLowThreshold}`} />
            <Kpi
              label="Top órdenes"
              value={formatNumber(suppliers.topByOrders[0]?.ordersCount ?? 0)}
              hint={suppliers.topByOrders[0]?.name ?? 'Sin datos'}
            />
          </>
        }
      >
        <Card title="Top 5 proveedores por órdenes">
          <BarList
            empty="Sin proveedores registrados."
            items={suppliers.topByOrders.map((row) => ({ key: row.id, label: row.name, value: row.ordersCount }))}
          />
        </Card>
        <Card title="Insumos por estado">
          <BarList items={counted(suppliers.suppliesByState)} empty="Sin insumos registrados." />
        </Card>
      </Section>
    </>
  );
}

/** Panel de control: las cifras del negocio en el rango elegido */
export function DashboardPage() {
  const search = route.useSearch();
  const dashboard = useQuery(dashboardQuery(search));
  const calculate = () => void dashboard.refetch();

  let body: ReactNode;
  if (dashboard.data)
    body = (
      <>
        {/* Cifras de otros filtros: siguen en pantalla hasta que se vuelva a calcular */}
        {dashboard.isPlaceholderData && !dashboard.isFetching && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
            {`Estas cifras son de ${DASHBOARD_RANGES[dashboard.data.params.range].toLowerCase()} con umbral ${dashboard.data.params.stockLowThreshold}. `}
            Pulsa «Calcular indicadores» para ver los filtros elegidos.
          </p>
        )}
        <Sections data={dashboard.data} />
      </>
    );
  else if (dashboard.isError)
    body = (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <p className="text-gray-700">{errorMessage(dashboard.error)}</p>
        <button
          type="button"
          onClick={calculate}
          className="cursor-pointer rounded-2xl bg-[#F7D2E0] px-4 py-1 font-semibold hover:bg-[#F3B3CB]"
        >
          Reintentar
        </button>
      </div>
    );
  else if (dashboard.isFetching) body = <Spinner message="Calculando indicadores..." />;
  else
    body = (
      <div className="flex justify-center py-12">
        <CalculateButton isFetching={false} onClick={calculate} large />
      </div>
    );

  return (
    <section className="-mr-1 min-h-0 flex-1 overflow-y-auto pr-1">
      <div className="flex flex-col gap-4 pb-6 sm:gap-5">
        <PageHeader title="Panel de Control" subtitle="Este es el resumen de tu negocio." />
        <Controls
          currencies={dashboard.data?.availableCurrencies ?? [search.currency]}
          isFetching={dashboard.isFetching}
          onCalculate={dashboard.data ? calculate : undefined}
        />
        <SectionNav />
        {body}
      </div>
    </section>
  );
}
