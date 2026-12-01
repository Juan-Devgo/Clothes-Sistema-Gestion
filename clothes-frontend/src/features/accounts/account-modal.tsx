import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ImageIcon } from '@/components/icons';
import { StateBadge } from '@/components/table/cells';
import { Modal } from '@/components/ui/modal';
import { CustomerEventsTab } from '@/features/customers/customer-events-tab';
import { fullName, type Customer } from '@/features/customers/api';
import { errorMessage } from '@/lib/query-client';
import { formatMoney } from '@/lib/format';
import { ACCOUNT_STATE_COLORS, ACCOUNT_STATES, customerAccountQuery, type Account } from './api';
import { PaymentsTab } from './payments-tab';
import { ProductsTab } from './products-tab';
import { PurchasesTab } from './purchases-tab';
import { SaleSummaryModal } from './sale-summary';

type Tone = 'neutral' | 'debt' | 'ok';

const TONES: Record<Tone, { box: string; value: string }> = {
  neutral: { box: 'border border-gray-200', value: 'text-gray-900' },
  debt: { box: 'border border-red-200 bg-red-50', value: 'text-red-700' },
  ok: { box: 'border border-green-200 bg-green-50', value: 'text-green-700' },
};

function SummaryCard({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className={`rounded-lg px-3 py-2 ${TONES[tone].box}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${TONES[tone].value}`}>{value}</p>
    </div>
  );
}

function AccountHeader({ customer, account }: { customer: Customer; account: Account }) {
  const money = (minor: number) => formatMoney(minor, account.currency);
  const [summary, setSummary] = useState(false);
  const contact = [customer.phone, customer.email].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-pink-100 font-semibold text-pink-700">
          {customer.firstName[0]}
          {customer.lastName[0]}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-gray-900 sm:text-lg">{fullName(customer)}</h3>
          <p className="truncate text-xs text-gray-500 sm:text-sm">{contact}</p>
        </div>
        {account.balance > 0 && (
          <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-semibold text-red-700 tabular-nums">Debe {money(account.balance)}</span>
        )}
        <span title={ACCOUNT_STATES[account.state].description}>
          <StateBadge code={account.state} label={ACCOUNT_STATES[account.state].label} colors={ACCOUNT_STATE_COLORS} />
        </span>
        {account.buckets.length > 0 && (
          <button
            type="button"
            onClick={() => setSummary(true)}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:outline-none sm:ml-2 sm:w-auto"
          >
            <ImageIcon className="size-5" />
            Generar resumen
          </button>
        )}
      </div>
      {summary && <SaleSummaryModal customer={customer} account={account} isOpen onClose={() => setSummary(false)} />}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SummaryCard label="Total cargado" value={money(account.totalCharged)} />
        <SummaryCard label="Total abonado" value={money(account.totalPaid)} />
        <SummaryCard label="Saldo pendiente" value={money(account.balance)} tone={account.balance > 0 ? 'debt' : 'neutral'} />
        <SummaryCard label="Saldo a favor" value={money(account.available)} tone={account.available > 0 ? 'ok' : 'neutral'} />
      </div>
    </div>
  );
}

interface Tab {
  id: string;
  label: string;
  render: (customer: Customer, account: Account) => ReactNode;
}

const TABS: Tab[] = [
  { id: 'payments', label: 'Pagos', render: (_customer, account) => <PaymentsTab account={account} /> },
  { id: 'purchases', label: 'Compras', render: (customer, account) => <PurchasesTab customer={customer} account={account} /> },
  { id: 'products', label: 'Productos', render: (customer, account) => <ProductsTab customer={customer} account={account} /> },
  { id: 'events', label: 'Eventos', render: (customer) => <CustomerEventsTab customer={customer} /> },
];

function AccountBody({ customer }: { customer: Customer }) {
  const [active, setActive] = useState(TABS[0]!.id);
  const account = useQuery(customerAccountQuery(customer.id));

  if (account.isPending) return <p className="py-8 text-center text-gray-500">Cargando cuenta...</p>;
  if (account.isError) {
    return (
      <p role="alert" className="py-8 text-center text-red-700">
        {errorMessage(account.error)}
      </p>
    );
  }

  const tab = TABS.find((candidate) => candidate.id === active) ?? TABS[0]!;
  return (
    <div className="flex min-h-0 flex-col gap-4">
      <AccountHeader customer={customer} account={account.data} />
      <div role="tablist" aria-label="Secciones de la cuenta" className="flex gap-1 border-b border-gray-200">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === tab.id}
            onClick={() => setActive(id)}
            className="cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm font-medium text-gray-500 hover:text-gray-700 aria-selected:border-pink-600 aria-selected:text-pink-700"
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tab.label} className="flex min-h-0 flex-col">
        {tab.render(customer, account.data)}
      </div>
    </div>
  );
}

/** Cuenta de un cliente: su estado, sus totales y las pestañas de movimientos */
export function AccountModal({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  return (
    <Modal isOpen={customer !== null} onClose={onClose} title={customer ? `Cuenta de ${fullName(customer)}` : ''} size="2xl">
      {customer && <AccountBody customer={customer} />}
    </Modal>
  );
}
