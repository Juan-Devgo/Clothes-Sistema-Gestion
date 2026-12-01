import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '@/components/ui/modal';

describe('Modal', () => {
  test('cerrado no pinta nada', () => {
    render(
      <Modal isOpen={false} onClose={() => {}} title="Crear">
        contenido
      </Modal>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('abierto muestra título y contenido y bloquea el scroll del fondo', () => {
    render(
      <Modal isOpen onClose={() => {}} title="Crear ubicación">
        contenido
      </Modal>,
    );

    expect(screen.getByRole('dialog', { name: 'Crear ubicación' })).toBeDefined();
    expect(screen.getByText('contenido')).toBeDefined();
    expect(document.body.style.overflow).toBe('hidden');
  });

  test('Escape, el botón y el fondo cierran; un clic adentro no', async () => {
    const user = userEvent.setup();
    const onClose = mock(() => {});
    render(
      <Modal isOpen onClose={onClose} title="Crear">
        <p>contenido</p>
      </Modal>,
    );

    await user.click(screen.getByText('contenido'));
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Cerrar' }));
    await user.click(screen.getByTestId('modal-backdrop'));

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  test('al cerrarse devuelve el scroll', () => {
    const { rerender } = render(
      <Modal isOpen onClose={() => {}}>
        x
      </Modal>,
    );
    rerender(
      <Modal isOpen={false} onClose={() => {}}>
        x
      </Modal>,
    );

    expect(document.body.style.overflow).toBe('');
  });
});
