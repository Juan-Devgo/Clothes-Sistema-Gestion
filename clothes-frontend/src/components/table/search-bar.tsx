import { useEffect, useRef, useState } from 'react';
import { CloseIcon, FilterIcon } from '@/components/icons';

export interface SearchFieldOption {
  id: string;
  label: string;
}

interface SearchBarProps {
  fields: readonly SearchFieldOption[];
  /** Búsqueda aplicada (de la URL o del estado local de la tabla) */
  query: string;
  /** Campos activos; `undefined` = todos */
  activeFields: readonly string[] | undefined;
  onChange: (next: { search: string; fields: string[] }) => void;
  debounceMs?: number;
}

/**
 * Caja de búsqueda con menú "Buscar en" para elegir los campos.
 *
 * El texto se aplica con debounce; limpiar o cambiar los campos se aplica de
 * inmediato. Si la búsqueda cambia desde afuera (p. ej. un enlace con
 * `?search=`), la caja la adopta.
 */
export function SearchBar({ fields, query, activeFields, onChange, debounceMs = 300 }: SearchBarProps) {
  const [text, setText] = useState(query);
  const [emitted, setEmitted] = useState(query);
  const [prevQuery, setPrevQuery] = useState(query);
  const [menuOpen, setMenuOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Adopta la búsqueda externa, pero no pisa lo que el usuario está escribiendo.
  if (prevQuery !== query) {
    setPrevQuery(query);
    if (query !== emitted) setText(query);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  const active: string[] = activeFields ? [...activeFields] : fields.map((field) => field.id);

  function emit(search: string, nextFields: string[]) {
    clearTimeout(timer.current);
    setEmitted(search);
    onChange({ search, fields: nextFields });
  }

  function handleInput(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => emit(value, active), debounceMs);
  }

  function toggleField(id: string, checked: boolean) {
    const next = checked ? fields.map((f) => f.id).filter((f) => f === id || active.includes(f)) : active.filter((f) => f !== id);
    emit(text, next);
  }

  return (
    <div className="flex w-full flex-row flex-wrap items-center gap-2">
      <div className="relative min-w-32 max-w-96 flex-1">
        <input
          type="search"
          placeholder="Buscar"
          aria-label="Buscar"
          value={text}
          onChange={(event) => handleInput(event.target.value)}
          className="w-full rounded-lg border border-gray-200 bg-white px-4 py-2 pr-9 transition-all focus:border-transparent focus:ring-2 focus:ring-pink-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            onClick={() => {
              setText('');
              emit('', active);
            }}
            aria-label="Limpiar búsqueda"
            className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
          >
            <CloseIcon />
          </button>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label="Mostrar filtros"
          aria-expanded={menuOpen}
          className={`cursor-pointer rounded-lg border bg-white px-3 py-2 transition-all ${
            menuOpen ? 'border-pink-400 text-pink-600 ring-2 ring-pink-400' : 'border-gray-200 text-gray-700 hover:ring-2 hover:ring-pink-400'
          }`}
        >
          <FilterIcon />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" aria-hidden onClick={() => setMenuOpen(false)} />
            <div className="absolute top-full left-0 z-20 mt-2 min-w-48 rounded-xl border border-gray-200 bg-white p-3 shadow-lg sm:right-0 sm:left-auto">
              <p className="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">Buscar en</p>
              {fields.map((field) => (
                <label key={field.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-pink-50">
                  <input
                    type="checkbox"
                    checked={active.includes(field.id)}
                    onChange={(event) => toggleField(field.id, event.target.checked)}
                    className="cursor-pointer accent-pink-600"
                  />
                  <span className="text-sm text-gray-700">{field.label}</span>
                </label>
              ))}
            </div>
          </>
        )}
      </div>

      {active.length === 0 && (
        <span className="text-sm text-gray-500">Active al menos un filtro para que la búsqueda funcione.</span>
      )}
    </div>
  );
}
