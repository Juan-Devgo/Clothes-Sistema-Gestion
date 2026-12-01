import { mock } from 'bun:test';

/**
 * Contexto 2D de mentiras: happy-dom no dibuja. Guarda lo que se escribe para
 * comprobar el contenido de la imagen; cada carácter mide 8 px.
 */
export class FakeContext2D {
  readonly texts: string[] = [];
  font = '';
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  textAlign = 'left';
  textBaseline = 'alphabetic';

  fillText(text: string) {
    this.texts.push(text);
  }

  measureText(text: string) {
    return { width: text.length * 8 };
  }

  scale() {}
  fillRect() {}
  beginPath() {}
  moveTo() {}
  lineTo() {}
  stroke() {}
  roundRect() {}
  rect() {}
  fill() {}
}

/** Pone el canvas falso en `HTMLCanvasElement`; devuelve cómo deshacerlo y el último contexto */
export function installFakeCanvas() {
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const original = { getContext: proto.getContext, toBlob: proto.toBlob };
  const contexts: FakeContext2D[] = [];
  proto.getContext = function getContext() {
    const context = new FakeContext2D();
    contexts.push(context);
    return context;
  };
  proto.toBlob = function toBlob(callback: (blob: Blob | null) => void) {
    callback(new Blob(['png'], { type: 'image/png' }));
  };
  const createObjectURL = mock(() => 'blob:resumen');
  const revokeObjectURL = mock(() => undefined);
  const originalUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;

  return {
    contexts,
    restore() {
      proto.getContext = original.getContext;
      proto.toBlob = original.toBlob;
      URL.createObjectURL = originalUrl.create;
      URL.revokeObjectURL = originalUrl.revoke;
    },
  };
}
