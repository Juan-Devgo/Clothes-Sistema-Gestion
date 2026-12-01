import { describe, expect, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { CodeInput } from '@/features/auth/components/code-input';

function Harness() {
  const [code, setCode] = useState('');
  return (
    <>
      <CodeInput onChange={setCode} />
      <output>{code}</output>
    </>
  );
}

const digit = (n: number) => screen.getByLabelText(`Dígito ${n} del código`) as HTMLInputElement;

describe('CodeInput', () => {
  test('escribir avanza al siguiente dígito', async () => {
    render(<Harness />);
    await userEvent.setup().type(digit(1), '1234');

    expect(screen.getByRole('status').textContent).toBe('1234');
    expect(document.activeElement).toBe(digit(4));
  });

  test('ignora lo que no es número', async () => {
    render(<Harness />);
    await userEvent.setup().type(digit(1), 'a1b');

    expect(screen.getByRole('status').textContent).toBe('1');
  });

  test('borrar en un dígito vacío vuelve al anterior', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(digit(1), '12');
    await user.keyboard('{Backspace}{Backspace}');

    expect(screen.getByRole('status').textContent).toBe('1');
    expect(document.activeElement).toBe(digit(2));
    await user.keyboard('{Backspace}');
    expect(document.activeElement).toBe(digit(1));
    expect(screen.getByRole('status').textContent).toBe('1');
  });

  test('las flechas mueven el foco', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(digit(2));
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(digit(1));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(digit(2));
  });

  test('pegar un código lo reparte entre las casillas', () => {
    render(<Harness />);
    fireEvent.paste(digit(1), { clipboardData: { getData: () => ' 98-76 ' } });

    expect(screen.getByRole('status').textContent).toBe('9876');
    expect(digit(4).value).toBe('6');
  });
});
