import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import type { Identified, ResourceApi } from '@/lib/api/resource';
import { useFormMutation } from './use-form-mutation';

/** Aviso al guardar; puede depender de lo guardado (la venta que se sumó a otra) */
type SaveMessage<T> = string | ((saved: T) => string);

export interface SaveMessages<T = never> {
  created: SaveMessage<T>;
  updated: SaveMessage<T>;
}

const messageFor = <T>(message: SaveMessage<T>, saved: T) => (typeof message === 'string' ? message : message(saved));

/** Edición masiva: a qué registros y cómo se llaman en plural (`eventos`) */
export interface BulkTarget {
  ids: readonly string[];
  plural: string;
  /** `promociones actualizadas` */
  feminine?: boolean;
}

/** `3 eventos actualizados.`, `2 promociones eliminadas.` */
export function bulkMessage(count: number, { plural, feminine }: Omit<BulkTarget, 'ids'>, verb: 'actualizad' | 'eliminad') {
  return `${count} ${plural} ${verb}${feminine ? 'as' : 'os'}.`;
}

/** Lo que recibe el formulario de un módulo */
export interface RecordFormProps<T> {
  /** `null` al crear o en edición masiva */
  record: T | null;
  /** Lo guardado; sin valor en edición masiva */
  onSaved: (saved?: T) => void;
  onCancel: () => void;
  bulk?: BulkTarget;
}

type Saver<T extends Identified, C> = Pick<ResourceApi<T, C>, 'create' | 'update'> &
  Partial<Pick<ResourceApi<T, C>, 'updateMany'>>;

/** Campos que la edición masiva va a cambiar */
export interface BulkFields {
  /** Cuántos registros se editan */
  count: number;
  enabled: ReadonlySet<string>;
  toggle: (name: string) => void;
}

function pick<C>(body: C, names: ReadonlySet<string>): Partial<C> {
  return Object.fromEntries(Object.entries(body as object).filter(([key]) => names.has(key))) as Partial<C>;
}

/**
 * Estado de un formulario de registro: crea si no hay `record`, si no lo edita.
 * En edición masiva solo manda los campos marcados, a todos los `bulk.ids`.
 * Avisa con el mensaje de la app anterior y entrega lo guardado.
 */
export function useRecordForm<T extends Identified, C>(
  resource: Saver<T, C>,
  { record, onSaved, bulk }: Pick<RecordFormProps<T>, 'record' | 'onSaved' | 'bulk'>,
  messages: SaveMessages<T>,
  /** Paso extra tras guardar uno (subir la foto); devuelve lo guardado al final */
  afterSave?: (saved: T) => Promise<T>,
) {
  const [enabled, setEnabled] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((name: string) => {
    setEnabled((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  }, []);

  const mutation = useFormMutation(
    async (body: C): Promise<T | undefined> => {
      if (bulk && resource.updateMany) {
        const { updated } = await resource.updateMany(bulk.ids, pick(body, enabled));
        toast.success(bulkMessage(updated, bulk, 'actualizad'));
        return undefined;
      }
      const saved = record ? await resource.update(record.id, body) : await resource.create(body);
      toast.success(messageFor(record ? messages.updated : messages.created, saved));
      return afterSave ? afterSave(saved) : saved;
    },
    (saved) => onSaved(saved),
  );

  function submit(body: C) {
    if (bulk && enabled.size === 0) {
      toast.error('No hay cambios para aplicar.');
      return;
    }
    mutation.submit(body);
  }

  return {
    submit,
    errors: mutation.fieldErrors,
    /** Para `<RecordForm {...form.props}>` */
    props: {
      mode: record || bulk ? ('edit' as const) : ('create' as const),
      isPending: mutation.isPending,
      error: mutation.formError,
      bulk: bulk ? { count: bulk.ids.length, enabled, toggle } : undefined,
    },
  };
}
