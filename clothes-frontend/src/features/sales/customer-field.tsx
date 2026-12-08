import type { ColumnDef } from '@tanstack/react-table';
import { useId, useState } from 'react';
import { FieldShell } from '@/components/form/fields';
import { PersonIcon } from '@/components/icons';
import { Truncated, orDash } from '@/components/table/cells';
import type { SearchField } from '@/components/table/data-table';
import { RecordPicker } from '@/components/table/record-picker';
import { customersApi, fullName, type Customer } from '@/features/customers/api';

const columns: ColumnDef<Customer, any>[] = [
  { id: 'firstName', accessorKey: 'firstName', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.firstName} width="max-w-36" /> },
  { id: 'lastName', accessorKey: 'lastName', header: 'Apellido', cell: ({ row }) => <Truncated text={row.original.lastName} width="max-w-36" /> },
  { id: 'phone', accessorKey: 'phone', header: 'Teléfono', enableSorting: false, cell: ({ row }) => orDash(row.original.phone) },
];

const searchFields: SearchField<Customer>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'phone', label: 'Teléfono' },
  { id: 'email', label: 'Email' },
];

export interface ChosenCustomer {
  id: string;
  name: string;
}

interface CustomerFieldProps {
  value: ChosenCustomer | null;
  /** Sin `onChange` es de solo lectura: una venta no cambia de cliente */
  onChange?: (customer: ChosenCustomer) => void;
  errors?: readonly string[];
}

/** Cliente de la venta, elegido en un selector paginado del servidor. Ocupa una columna: comparte fila con los productos */
export function CustomerField({ value, onChange, errors }: CustomerFieldProps) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  return (
    <FieldShell id={id} label="Cliente" name="customerId" required errors={errors}>
      <div className="flex items-center gap-2">
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border-2 border-gray-200 px-4 py-2 text-sm">
          <PersonIcon className="size-4 shrink-0 text-gray-400" />
          <span className={`truncate ${value ? 'text-gray-900' : 'text-gray-400'}`} title={value?.name}>
            {value?.name ?? 'Selecciona un cliente'}
          </span>
        </div>
        {onChange && (
          <button
            id={id}
            type="button"
            aria-label="Seleccionar cliente"
            onClick={() => setPicking(true)}
            className="shrink-0 cursor-pointer rounded-lg bg-pink-100 px-4 py-2.5 text-sm font-semibold text-pink-700 hover:bg-pink-200"
          >
            Buscar
          </button>
        )}
      </div>
      {onChange && (
        <RecordPicker
          isOpen={picking}
          onClose={() => setPicking(false)}
          title="Seleccionar Cliente"
          source={{ queryKey: [...customersApi.key, 'picker'], fetchPage: customersApi.list }}
          columns={columns}
          searchFields={searchFields}
          rowName={fullName}
          single
          confirmLabel={() => 'Confirmar'}
          onConfirm={([customer]) => {
            if (customer) onChange({ id: customer.id, name: fullName(customer) });
            setPicking(false);
          }}
        />
      )}
    </FieldShell>
  );
}
