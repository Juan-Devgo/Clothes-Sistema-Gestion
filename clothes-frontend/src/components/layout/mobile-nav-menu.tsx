import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { MenuIcon } from '@/components/icons';
import { NAV_ITEMS, activeOptionsFor } from './nav-items';

/** Menú hamburguesa para pantallas < md. Se despliega a lo ancho bajo la barra. */
export function MobileNavMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div ref={ref} className="shrink-0 md:hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Abrir menú de navegación"
        aria-expanded={open}
        className={`cursor-pointer rounded-lg border p-1.5 transition-colors ${
          open ? 'border-pink-400 text-pink-600 ring-2 ring-pink-400' : 'border-gray-200 text-gray-600 hover:ring-2 hover:ring-pink-400'
        }`}
      >
        <MenuIcon />
      </button>

      {open && (
        <nav aria-label="Menú móvil" className="absolute top-full right-0 left-0 z-50 mt-2 rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={activeOptionsFor(item)}
              onClick={() => setOpen(false)}
              className="block px-4 py-2.5 text-sm font-semibold transition-colors"
              activeProps={{ className: 'bg-[#fc86b3] text-gray-800', 'aria-current': 'page' }}
              inactiveProps={{ className: 'text-gray-700 hover:bg-[#f7d0df]' }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
