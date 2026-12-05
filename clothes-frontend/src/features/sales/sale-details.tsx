import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { FormAlert, submitWith } from '@/components/form/record-form';
import { StateBadge } from '@/components/table/cells';
import { Spinner } from '@/components/ui/fallback';
import { Modal } from '@/components/ui/modal';
import { fullName } from '@/features/customers/api';
import { errorMessage } from '@/lib/query-client';
import { formatDate, formatMoney } from '@/lib/format';
import { labelOf, paymentMethodsQuery, SALE_STATE_COLORS, saleStatesQuery, saleViewQuery, salesApi, type Sale, type SaleView } from './api';
import { MethodBadge } from './method-badge';

const COP = (minor: number) => formatMoney(minor, 'COP');

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-semibold text-gray-800">{title}</h4>
      {children}
    </section>
  );
}

/** `centered`: columnas de catálogo (estado, método), centradas como en las tablas grandes */
function Table({ headers, centered = [], children }: { headers: string[]; centered?: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
          <tr>
            {headers.map((header) => (
              <th key={header} className={`px-3 py-2 ${centered.includes(header) ? 'text-center' : ''}`}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

function Summary({ label, value, tone = 'text-gray-900' }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${tone}`}>{COP(value)}</p>
    </div>
  );
}

/** Agrega una nota fechada a la descripción (`POST /sales/:id/notes`) */
function NoteForm({ saleId }: { saleId: string }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const append = useMutation({
    mutationFn: () => salesApi.appendNote(saleId, note.trim()),
    onSuccess: (view) => {
      toast.success('Nota agregada exitosamente.');
      setNote('');
      queryClient.setQueryData(saleViewQuery(saleId).queryKey, view);
      void queryClient.invalidateQueries({ queryKey: salesApi.key });
    },
  });
  return (
    <form className="flex flex-col gap-2" onSubmit={submitWith(() => append.mutate())}>
      <label htmlFor="sale-note" className="text-sm font-medium text-gray-600">
        Nueva nota
      </label>
      <textarea
        id="sale-note"
        rows={2}
        maxLength={500}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Ej: El cliente pasa el viernes por el resto."
        className="rounded-lg border-2 border-gray-200 px-3 py-2 text-sm focus:border-pink-400 focus:outline-none"
      />
      <button
        type="submit"
        disabled={append.isPending || note.trim() === ''}
        className="cursor-pointer self-end rounded-lg bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Agregar nota
      </button>
    </form>
  );
}

function Details({ sale }: { sale: SaleView }) {
  const methods = useQuery(paymentMethodsQuery);
  const states = useQuery(saleStatesQuery);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold text-gray-900">{fullName(sale.customer)}</h3>
          <p className="text-sm text-gray-500">
            {formatDate(sale.createdAt)}
            {sale.method && ` · ${labelOf(methods.data, sale.method)}`}
          </p>
        </div>
        <StateBadge code={sale.state} label={labelOf(states.data, sale.state)} colors={SALE_STATE_COLORS} />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Summary label="Total" value={sale.totalMinor} />
        <Summary label="Abonado" value={sale.paidMinor} tone="text-green-700" />
        <Summary label="Saldo pendiente" value={sale.ledger.balance} tone={sale.ledger.balance > 0 ? 'text-red-700' : undefined} />
        {sale.ledger.overpaid > 0 && <Summary label="Saldo a favor" value={sale.ledger.overpaid} tone="text-blue-700" />}
        {sale.adjustmentMinor !== 0 && <Summary label="Ajuste" value={sale.adjustmentMinor} />}
      </div>

      <Section title="Productos">
        <Table headers={['Producto', 'Cantidad', 'Pagadas', 'Estado', 'Precio', 'Subtotal']} centered={['Estado']}>
          {sale.details.map((detail) => (
            <tr key={detail.id}>
              <td className="px-3 py-2">{detail.productName}</td>
              <td className="px-3 py-2 tabular-nums">{detail.quantity}</td>
              <td className="px-3 py-2 tabular-nums">{detail.paidQuantity}</td>
              <td className="px-3 py-2 text-center">
                <StateBadge code={detail.state} label={labelOf(states.data, detail.state)} colors={SALE_STATE_COLORS} />
              </td>
              <td className="px-3 py-2 tabular-nums">{COP(detail.unitPriceMinor)}</td>
              <td className="px-3 py-2 tabular-nums">{COP(detail.unitPriceMinor * detail.quantity)}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section title="Abonos">
        {sale.payments.length === 0 ? (
          <p className="text-sm text-gray-500">Sin abonos registrados.</p>
        ) : (
          <Table headers={['Fecha', 'Método', 'Monto']} centered={['Método']}>
            {sale.payments.map((payment) => (
              <tr key={payment.id}>
                <td className="px-3 py-2">{formatDate(payment.createdAt)}</td>
                <td className="px-3 py-2 text-center">
                  <MethodBadge methods={methods.data} code={payment.method} />
                </td>
                <td className="px-3 py-2 tabular-nums">{COP(payment.amountMinor)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="Descripción">
        <p className="rounded-lg bg-gray-50 p-3 text-sm whitespace-pre-wrap text-gray-700">{sale.description || 'Sin descripción.'}</p>
        <NoteForm saleId={sale.id} />
      </Section>
    </div>
  );
}

function Loaded({ saleId }: { saleId: string }) {
  const view = useQuery(saleViewQuery(saleId));
  if (view.error) return <FormAlert message={errorMessage(view.error)} />;
  return view.data ? <Details sale={view.data} /> : <Spinner message="Cargando venta..." />;
}

export function SaleDetailsModal({ sale, onClose }: { sale: Sale | null; onClose: () => void }) {
  return (
    <Modal isOpen={sale !== null} onClose={onClose} title="Detalles de la Venta" size="xl">
      {sale && <Loaded saleId={sale.id} />}
    </Modal>
  );
}
