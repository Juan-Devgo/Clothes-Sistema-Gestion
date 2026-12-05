import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { InputField, SelectField, TextAreaField } from '@/components/form/fields';
import { RecordForm } from '@/components/form/record-form';
import { BoxIcon, CategoryIcon, DescriptionIcon, DollarIcon, TagIcon } from '@/components/icons';
import { useRecordForm, type RecordFormProps } from '@/hooks/use-record-form';
import { toOptions } from '@/lib/api/catalog';
import { formValues, numberOrUndefined } from '@/lib/form-data';
import { COP_STEP } from '@/lib/format';
import { errorMessage } from '@/lib/query-client';
import { categoriesQuery, productsApi, subcategoriesQuery, toMajor, toMinor, type Product } from './api';
import { KEEP_PHOTO, PhotoField, type PhotoChange } from './photo-field';

const FIELDS = ['name', 'priceMinor', 'stock', 'description', 'categoryCode', 'subcategoryCode'] as const;

const MESSAGES = { created: '¡Producto creado exitosamente!', updated: '¡Producto actualizado exitosamente!' };

/** Sube o quita la foto después de guardar; si falla, el producto ya quedó guardado */
async function applyPhoto(saved: Product, photo: PhotoChange): Promise<Product> {
  try {
    if (photo.kind === 'set') return await productsApi.setPhoto(saved.id, photo.file);
    if (photo.kind === 'remove') return await productsApi.removePhoto(saved.id);
  } catch (error) {
    toast.error(`El producto se guardó, pero no la foto: ${errorMessage(error)}`);
  }
  return saved;
}

export function ProductForm({ record, onCancel, ...props }: RecordFormProps<Product>) {
  const [photo, setPhoto] = useState<PhotoChange>(KEEP_PHOTO);
  const [categoryCode, setCategoryCode] = useState(record?.categoryCode ?? '');
  const [subcategoryCode, setSubcategoryCode] = useState(record?.subcategoryCode ?? '');
  const categories = useQuery(categoriesQuery);
  const subcategories = useQuery(subcategoriesQuery);
  const form = useRecordForm(productsApi, { record, ...props }, MESSAGES, (saved) => applyPhoto(saved, photo));
  const errors = form.errors;

  const ownSubcategories = (subcategories.data ?? []).filter((entry) => entry.categoryCode === categoryCode);
  const noSubcategories = categoryCode !== '' && ownSubcategories.length === 0;

  return (
    <RecordForm
      {...form.props}
      icon={<TagIcon className="size-8" />}
      submitLabel={record ? 'Guardar Cambios' : 'Crear Producto'}
      onSubmit={(element) => {
        const values = formValues(element, FIELDS);
        form.submit({ ...values, priceMinor: toMinor(values.priceMinor), stock: numberOrUndefined(values.stock) });
      }}
      onCancel={onCancel}
    >
      <InputField
        label="Nombre"
        name="name"
        required
        wide
        maxLength={100}
        defaultValue={record?.name}
        placeholder="Ej: Camiseta básica"
        icon={<TagIcon />}
        errors={errors.name}
      />
      <InputField
        label="Precio (COP)"
        name="priceMinor"
        type="number"
        required
        min={0}
        step={COP_STEP}
        defaultValue={record ? String(toMajor(record.priceMinor)) : undefined}
        placeholder="Ej: 50000"
        icon={<DollarIcon />}
        errors={errors.priceMinor}
      />
      <InputField
        label="Stock"
        name="stock"
        type="number"
        min={0}
        step={1}
        defaultValue={record ? String(record.stock) : undefined}
        placeholder="Ej: 10"
        icon={<BoxIcon className="size-4" />}
        errors={errors.stock}
      />
      <SelectField
        label="Categoría"
        name="categoryCode"
        options={toOptions(categories.data ?? [])}
        placeholder="Selecciona una categoría"
        value={categoryCode}
        onChange={(code) => {
          setCategoryCode(code);
          setSubcategoryCode('');
        }}
        icon={<CategoryIcon className="size-4" />}
        errors={errors.categoryCode}
      />
      <SelectField
        label="Subcategoría"
        name="subcategoryCode"
        options={toOptions(ownSubcategories)}
        placeholder={noSubcategories ? 'No hay subcategorías asociadas' : 'Selecciona una subcategoría'}
        value={subcategoryCode}
        onChange={setSubcategoryCode}
        disabled={categoryCode === '' || noSubcategories}
        icon={<CategoryIcon className="size-4" />}
        errors={errors.subcategoryCode}
      />
      <PhotoField currentUrl={record?.photoUrl ?? null} alt={record?.name ?? ''} value={photo} onChange={setPhoto} errors={errors.photo} />
      <TextAreaField
        label="Descripción"
        name="description"
        wide
        maxLength={500}
        defaultValue={record?.description}
        placeholder="Descripción del producto, materiales, tallas disponibles, etc."
        icon={<DescriptionIcon />}
        errors={errors.description}
      />
    </RecordForm>
  );
}
