import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';

interface CodeInputProps {
  /** Código actual; tiene `length` dígitos cuando está completo */
  onChange: (code: string) => void;
  length?: number;
  disabled?: boolean;
}

/**
 * Una casilla por dígito, como en la app anterior: avanza al escribir, vuelve
 * con Backspace, se mueve con las flechas y acepta pegar el código completo.
 * Para reiniciarla, cambiar su `key`.
 */
export function CodeInput({ onChange, length = 4, disabled }: CodeInputProps) {
  const [digits, setDigits] = useState<string[]>(() => Array.from({ length }, () => ''));
  const [slots] = useState(() => Array.from({ length }, (_, i) => `digit-${i + 1}`));
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  const focus = (index: number) => inputs.current[index]?.focus();

  const update = (next: string[]) => {
    setDigits(next);
    onChange(next.join(''));
  };

  const handleChange = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    if (raw && !digit) return;

    update(digits.map((value, i) => (i === index ? digit : value)));
    if (digit && index < length - 1) focus(index + 1);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === 'ArrowLeft' && index > 0) {
      focus(index - 1);
    } else if (event.key === 'ArrowRight' && index < length - 1) {
      focus(index + 1);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;

    update(Array.from({ length }, (_, i) => pasted[i] ?? ''));
    focus(Math.min(pasted.length, length - 1));
  };

  return (
    <fieldset className="flex justify-center gap-3" disabled={disabled}>
      <legend className="sr-only">Código de verificación</legend>
      {slots.map((slot, index) => (
        <input
          key={slot}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={2}
          aria-label={`Dígito ${index + 1} del código`}
          value={digits[index]}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          placeholder="-"
          className="size-14 rounded-lg border-2 border-gray-300 text-center text-2xl font-bold transition-colors duration-200 focus:border-[#F3B3CB] focus:outline-none disabled:opacity-50"
        />
      ))}
    </fieldset>
  );
}
