import type { ColumnDef } from '@tanstack/react-table';
import { PersonIcon } from '@/components/icons';
import { CrudTable } from '@/components/table/crud-table';
import type { SearchField } from '@/components/table/data-table';
import { PageHeader } from '@/pages/status-pages';
import { Truncated, orDash } from '@/components/table/cells';
import { suppliersApi, type Supplier } from './api';
import { SupplierForm } from './supplier-form';

const columns: ColumnDef<Supplier, any>[] = [
  { id: 'name', accessorKey: 'name', header: 'Nombre', cell: ({ row }) => <Truncated text={row.original.name} /> },
  { id: 'phone', header: 'Teléfono', enableSorting: false, cell: ({ row }) => orDash(row.original.phone) },
  { id: 'email', header: 'Email', enableSorting: false, cell: ({ row }) => <Truncated text={orDash(row.original.email)} /> },
  {
    id: 'offeredProducts',
    header: 'Productos',
    enableSorting: false,
    cell: ({ row }) => <Truncated text={row.original.offeredProducts} width="max-w-72" />,
  },
  {
    id: 'location',
    header: 'Ubicación',
    enableSorting: false,
    cell: ({ row }) => <Truncated text={orDash(row.original.location?.label)} width="max-w-44" />,
  },
  { id: 'ordersCount', accessorKey: 'ordersCount', header: 'Pedidos', meta: { className: 'text-center' } },
];

const searchFields: SearchField<Supplier>[] = [
  { id: 'name', label: 'Nombre' },
  { id: 'offeredProducts', label: 'Productos' },
  { id: 'location', label: 'Ubicación' },
];

export function SuppliersPage() {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Registros de Proveedores" icon={<PersonIcon className="size-6 text-violet-600 sm:size-8" />} />
      <CrudTable
        resource={suppliersApi}
        noun="Proveedor"
        columns={columns}
        searchFields={searchFields}
        rowName={(row) => row.name}
        emptyMessage="No hay proveedores registrados."
        deletedMessage="¡Proveedor eliminado exitosamente!"
        deleteWarning={() => 'Sus insumos quedarán sin proveedor.'}
        Form={SupplierForm}
      />
    </section>
  );
}
