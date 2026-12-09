import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { SelectField } from '@/components/form/fields';
import { CopyIcon, DownloadIcon, WhatsappIcon } from '@/components/icons';
import { Modal } from '@/components/ui/modal';
import { type Customer } from '@/features/customers/api';
import { formatMoney } from '@/lib/format';
import { accountApi, bucketLabel, type Account, type AccountSummary } from './api';
import { downloadBlob, renderSummaryPng, summaryFileName, summaryShareText, summaryTitle } from './summary-image';

const keyOf = (summary: AccountSummary) => summary.saleId ?? '';

const optionLabel = (summary: AccountSummary) => {
  const label = bucketLabel({ saleId: summary.saleId, date: summary.date ?? '' });
  return summary.debt > 0 ? `${label} · debe ${formatMoney(summary.debt, summary.currency)}` : `${label} · al día`;
};

/** El PNG del resumen elegido y su URL para la vista previa; se rehace al cambiar de compra */
function useSummaryPng(summary: AccountSummary | undefined) {
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    setPng(null);
    if (!summary) return;
    let url: string | null = null;
    let cancelled = false;
    renderSummaryPng(summary)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPng({ blob, url });
      })
      .catch(() => {
        if (!cancelled) toast.error('No se pudo generar el resumen.');
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [summary]);

  return png;
}

/** Copia el PNG al portapapeles; `false` si el navegador no deja (sin soporte, sin permiso o sin foco) */
async function copyImage(blob: Blob): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return true;
  } catch {
    return false;
  }
}

const actionButton =
  'flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60';

function SummaryBody({ customer, summaries }: { customer: Customer; summaries: readonly AccountSummary[] }) {
  // Se propone la compra que todavía debe algo (la más reciente); si no, la última
  const [selected, setSelected] = useState(() => keyOf(summaries.find((summary) => summary.debt > 0) ?? summaries[0]!));
  const summary = summaries.find((candidate) => keyOf(candidate) === selected) ?? summaries[0];
  const png = useSummaryPng(summary);
  const [sharing, setSharing] = useState(false);

  function download() {
    if (!png || !summary) return;
    downloadBlob(png.blob, summaryFileName(summary));
    toast.success('Resumen descargado.');
  }

  async function copy() {
    if (!png) return;
    if (await copyImage(png.blob)) toast.success('Imagen copiada al portapapeles.');
    else toast.error('No se pudo copiar la imagen: descárgala con «Descargar PNG».');
  }

  async function share() {
    if (!png || !summary) return;
    const fileName = summaryFileName(summary);
    const file = new File([png.blob], fileName, { type: 'image/png' });
    const text = summaryShareText(summary);

    // Con la Web Share API el PNG viaja como archivo y WhatsApp aparece entre
    // las apps del sistema. Donde no exista (escritorio, sobre todo) se copia
    // la imagen y se abre el chat con el mensaje, porque wa.me solo acepta
    // texto: en WhatsApp Web basta pegarla. Si no se puede copiar, se baja.
    if (navigator.canShare?.({ files: [file] })) {
      setSharing(true);
      try {
        await navigator.share({ files: [file], text, title: summaryTitle(summary) });
      } catch (error) {
        // Cancelar el diálogo de compartir no es un error que informar
        if ((error as Error | undefined)?.name !== 'AbortError') toast.error('No se pudo compartir el resumen.');
      } finally {
        setSharing(false);
      }
      return;
    }

    // Se copia antes de abrir el chat: con la pestaña nueva al frente el documento
    // pierde el foco y el portapapeles rechaza la escritura
    const copied = await copyImage(png.blob);
    if (!copied) downloadBlob(png.blob, fileName);
    const phone = customer.phone.replaceAll(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    toast.success(copied ? 'Imagen copiada: pégala en el chat de WhatsApp (Ctrl+V).' : 'Resumen descargado: adjúntalo en el chat de WhatsApp.');
  }

  const busy = !png || sharing;
  return (
    <div className="flex flex-col gap-4">
      {summaries.length > 1 && (
        <SelectField
          label="Compra a resumir"
          name="summary"
          options={summaries.map((candidate) => ({ value: keyOf(candidate), label: optionLabel(candidate) }))}
          value={selected}
          onChange={setSelected}
        />
      )}
      {/* Vista previa: el PNG tal cual se va a compartir */}
      <div className="flex justify-center rounded-lg border border-gray-200 bg-gray-50 p-3">
        {png && summary ? (
          <img
            src={png.url}
            alt={`Resumen de la ${summaryTitle(summary).toLowerCase()} de ${summary.customerName}`}
            className="max-h-[60vh] w-full max-w-lg rounded-md object-contain shadow-sm"
          />
        ) : (
          <div className="h-80 w-full max-w-lg animate-pulse rounded-md bg-gray-200" />
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => void copy()} disabled={busy} className={`${actionButton} bg-gray-700 hover:bg-gray-800`}>
          <CopyIcon className="size-5" />
          Copiar
        </button>
        <button type="button" onClick={() => void share()} disabled={busy} className={`${actionButton} bg-green-600 hover:bg-green-700`}>
          <WhatsappIcon className="size-5" />
          Compartir por WhatsApp
        </button>
        <button type="button" onClick={download} disabled={busy} className={`${actionButton} bg-indigo-600 hover:bg-indigo-700`}>
          <DownloadIcon className="size-5" />
          Descargar PNG
        </button>
      </div>
    </div>
  );
}

/** Resumen de una compra de la cuenta como imagen, para mandárselo al cliente */
export function SaleSummaryModal({ customer, account, isOpen, onClose }: { customer: Customer; account: Account; isOpen: boolean; onClose: () => void }) {
  const summaries = useQuery({ ...accountApi.summariesQuery(account.id), enabled: isOpen });

  let body: ReactNode;
  if (!summaries.data) body = <div className="h-80 w-full animate-pulse rounded-md bg-gray-200" />;
  else if (summaries.data.length === 0)
    body = <p className="py-6 text-center text-gray-600">Este cliente no tiene compras ni productos registrados para resumir.</p>;
  else body = <SummaryBody customer={customer} summaries={summaries.data} />;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Resumen de la compra">
      {body}
    </Modal>
  );
}
