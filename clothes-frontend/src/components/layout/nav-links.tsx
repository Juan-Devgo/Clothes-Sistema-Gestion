import { useEffect, useRef, useState } from 'react';
import { Link, useMatchRoute } from '@tanstack/react-router';
import { NAV_ITEMS, activeOptionsFor } from './nav-items';

/**
 * Cuántos enlaces caben en la barra según el ancho; el resto va a "Más".
 * md: 3, lg (≥1024): 5, xl (≥1280): todos.
 */
const BAR_CLASS = (index: number) => (index < 3 ? 'flex' : index < 5 ? 'hidden lg:flex' : 'hidden xl:flex');
const MENU_CLASS = (index: number) => (index < 3 ? 'hidden' : index < 5 ? 'block lg:hidden' : 'block');

function visibleInBar(index: number, width: number) {
  if (width >= 1280) return true;
  if (width >= 1024) return index < 5;
  return index < 3;
}

const pill = 'block rounded-full px-2 py-1 text-base font-bold whitespace-nowrap transition-colors duration-200';
const menuItem = 'px-4 py-2 text-sm font-semibold transition-colors';

export function NavLinks() {
  const matchRoute = useMatchRoute();
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onResize = () => setWidth(window.innerWidth);
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // "Más" se marca activo si la página actual quedó dentro del menú.
  const activeInMenu = NAV_ITEMS.some(
    (item, index) => !visibleInBar(index, width) && matchRoute({ to: item.to, fuzzy: !activeOptionsFor(item).exact }),
  );

  return (
    <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
      <ul className="flex flex-row gap-1">
        {NAV_ITEMS.map((item, index) => (
          <li key={item.to} className={`shrink-0 ${BAR_CLASS(index)}`}>
            <Link
              to={item.to}
              activeOptions={activeOptionsFor(item)}
              className={pill}
              activeProps={{ className: 'bg-[#fc86b3]', 'aria-current': 'page' }}
              inactiveProps={{ className: 'hover:bg-[#f7d0df]' }}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>

      <div ref={menuRef} className="relative shrink-0 xl:hidden">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-haspopup="menu"
          className={`cursor-pointer rounded-full px-2 py-1 text-base font-bold whitespace-nowrap transition-colors ${
            open || activeInMenu ? 'bg-[#fc86b3]' : 'hover:bg-[#f7d0df]'
          }`}
        >
          Más
        </button>

        {open && (
          <div role="menu" className="absolute top-full left-0 z-50 mt-2 min-w-44 rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
            {NAV_ITEMS.map((item, index) => (
              <Link
                key={item.to}
                to={item.to}
                role="menuitem"
                activeOptions={activeOptionsFor(item)}
                onClick={() => setOpen(false)}
                className={`${menuItem} ${MENU_CLASS(index)}`}
                activeProps={{ className: 'bg-[#fc86b3] text-gray-800', 'aria-current': 'page' }}
                inactiveProps={{ className: 'text-gray-700 hover:bg-[#f7d0df]' }}
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
