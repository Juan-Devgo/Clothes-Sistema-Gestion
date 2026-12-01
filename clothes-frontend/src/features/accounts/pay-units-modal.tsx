import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { FormButtons, submitWith } from '@/components/form/record-form';
import { Modal } from '@/components/ui/modal';
import type { SaleDetail } from '@/features/sales/api';
import { formatMoney } from '@/lib/format';
import { accountApi } from './api';

const COP = (minor: number) => formatMoney(minor, 'COP');

const stepButton =
  'flex size-10 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-xl font-semibold text-gray-700 hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-40';

interface PayUnitsProps {
  detail: SaleDetail;
  /** Abonado a la compra del detalle y sin asignar: tope de lo que se marca */
  available: number;
  onDone: (saved: boolean) => void;
}

/**
 * Cuántas unidades de un producto fiado quedan pagadas, con el saldo de su
 * compra (3 camisas separadas y el cliente paga una para llevársela).
 */
function PayUnits({ detail, available, onDone }: PayUnitsProps) {
  const price = detail.unitPriceMinor;
  const affordable = price > 0 ? Math.floor(available / price) : detail.quantity;
  const maxUnits = Math.min(detail.quantity, detail.paidQuantity + affordable);
  // Arranca en lo que alcance el saldo
  const [units, setUnits] = useState(maxUnits);
  const cost = (units - detail.paidQuantity) * price;

  const save = useMutation({
    mutationFn: () => accountApi.setPaidUnits(detail.id, units),
    onSuccess: () => {
      toast.success('Unidades pagadas actualizadas.');
      onDone(true);
    },
  });

  return (
    <form className="flex flex-col gap-4" onSubmit={submitWith(() => save.mutate())}>
      <p className="text-sm text-gray-700">
        <span className="font-medium">{detail.productName}</span> tiene {detail.quantity} unidades fiadas
        {detail.paidQuantity > 0 && `, ${detail.paidQuantity} ya pagada(s)`}. Elige cuántas quedan pagadas para que el cliente pueda
        llevárselas.
      </p>
      <div className="flex items-center justify-center gap-4">
        <button type="button" aria-label="Quitar una unidad" disabled={units <= 0} onClick={() => setUnits(units - 1)} className={stepButton}>
          −
        </button>
        <div className="min-w-20 text-center">
          <p className="text-2xl font-bold text-gray-900">
            <span>{units}</span>
            <span className="text-base font-normal text-gray-500"> / {detail.quantity}</span>
          </p>
          <p className="text-[11px] text-gray-500">unidades pagadas</p>
        </div>
        <button type="button" aria-label="Agregar una unidad" disabled={units >= maxUnits} onClick={() => setUnits(units + 1)} className={stepButton}>
          +
        </button>
      </div>
      <dl className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-gray-600">Saldo disponible</dt>
          <dd className="font-medium text-gray-900 tabular-nums">{COP(available)}</dd>
        </div>
        <div className="mt-1 flex justify-between">
          <dt className="text-gray-600">{cost >= 0 ? 'Se descuenta' : 'Se devuelve'}</dt>
          <dd className={`font-medium tabular-nums ${cost >= 0 ? 'text-red-700' : 'text-green-700'}`}>{COP(Math.abs(cost))}</dd>
        </div>
        <div className="mt-1 flex justify-between border-t border-gray-200 pt-1">
          <dt className="text-gray-600">Queda disponible</dt>
          <dd className="font-semibold text-gray-900 tabular-nums">{COP(available - cost)}</dd>
        </div>
      </dl>
      <FormButtons isPending={save.isPending} submitLabel="Confirmar" color="bg-green-600 hover:bg-green-700" onCancel={() => onDone(false)} />
    </form>
  );
}

export function PayUnitsModal({ detail, available, onDone }: Omit<PayUnitsProps, 'detail'> & { detail: SaleDetail | null }) {
  return (
    <Modal isOpen={detail !== null} onClose={() => onDone(false)} title="Pago de unidades">
      {/* `key`: cada producto entra con su propio valor inicial */}
      {detail && <PayUnits key={detail.id} detail={detail} available={available} onDone={onDone} />}
    </Modal>
  );
}
