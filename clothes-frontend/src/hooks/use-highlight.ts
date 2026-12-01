import { useCallback, useEffect, useRef, useState } from 'react';

/** Lo que dura la animación `row-highlight-animation` (`index.css`) */
export const HIGHLIGHT_MS = 2500;

/** Filas recién creadas o editadas: se resaltan un momento y se olvidan */
export function useHighlight(): [readonly string[], (ids: readonly string[]) => void] {
  const [ids, setIds] = useState<readonly string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const highlight = useCallback((next: readonly string[]) => {
    clearTimeout(timer.current);
    setIds(next);
    timer.current = setTimeout(() => setIds([]), HIGHLIGHT_MS);
  }, []);

  return [ids, highlight];
}
