import { afterEach } from 'bun:test';
import { cleanup } from '@testing-library/react';

// Va en un preload aparte: tiene que cargarse después de registrar el DOM.
afterEach(() => {
  cleanup();
});
