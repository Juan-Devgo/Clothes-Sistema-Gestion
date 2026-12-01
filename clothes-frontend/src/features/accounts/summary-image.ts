/**
 * Resumen de compra dibujado como PNG
 *
 * Portado de `lib/sale-summary-image.ts` de la app anterior, con el mismo
 * diseño. Se pinta directo en un canvas en vez de capturar el DOM: la imagen no
 * depende de las hojas de estilo de la app ni de librerías externas, y sale
 * idéntica en cualquier navegador.
 *
 * Es también la vista previa del modal: lo que se confirma en pantalla es
 * exactamente el archivo que se comparte. Las cifras vienen armadas del backend
 * (`GET /accounts/:id/summaries`), así la resta siempre cuadra con el libro.
 */

import { formatDate, formatMoney } from '@/lib/format';
import type { AccountSummary } from './api';

/** Se dibuja al doble para que el texto no salga borroso en pantallas retina */
const SCALE = 2;
const WIDTH = 760;
const PADDING = 40;
const CONTENT = WIDTH - PADDING * 2;
const LEFT = PADDING;
const RIGHT = WIDTH - PADDING;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const COLORS = {
  ink: '#111827',
  muted: '#6b7280',
  line: '#e5e7eb',
  green: '#16a34a',
  greenSoft: '#f0fdf4',
  greenLine: '#bbf7d0',
  red: '#dc2626',
  redSoft: '#fef2f2',
  redLine: '#fecaca',
  blue: '#08519C',
  paper: '#ffffff',
};

/**
 * Columnas de la tabla de productos: el nombre ocupa el bloque de la izquierda
 * y las otras cuatro reparten el resto en bloques iguales, alineadas a la
 * derecha. Los valores son el borde derecho de cada bloque, desde el margen.
 */
const COLUMN_WIDTH = 120;
const NAME_WIDTH = CONTENT - COLUMN_WIDTH * 4;
const PRODUCT_COLUMNS = {
  name: 0,
  date: NAME_WIDTH + COLUMN_WIDTH,
  unitPrice: NAME_WIDTH + COLUMN_WIDTH * 2,
  /** La cantidad va centrada en su bloque: es corta y así no deja un hueco */
  quantity: NAME_WIDTH + COLUMN_WIDTH * 2.5,
  subtotal: CONTENT,
};

/** Aire que se le deja al nombre antes de la primera columna numérica */
const NAME_GUTTER = 24;
const ROW_HEIGHT = 30;
/** Caja de la deuda: dos sumandos, la línea de la resta y el resultado */
const DEBT_BOX_HEIGHT = 148;

const ERROR = 'No se pudo generar la imagen del resumen.';

/** `COP $120.000` */
const formatTotal = (summary: AccountSummary, minor: number) => formatMoney(minor, summary.currency);

/** `$120.000`: en las filas la moneda se omite, va una sola vez en los totales */
const formatAmount = (summary: AccountSummary, minor: number) => formatTotal(summary, minor).replace(`${summary.currency} `, '');

interface TextStyle {
  size: number;
  weight?: number;
  color?: string;
  align?: CanvasTextAlign;
}

function drawText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, { size, weight = 400, color = COLORS.ink, align = 'left' }: TextStyle) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
}

/** Recorta el texto con puntos suspensivos si no cabe en el ancho dado (usa la fuente puesta) */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trim()}…`;
}

function drawLine(ctx: CanvasRenderingContext2D, y: number, from = LEFT, to = RIGHT, color = COLORS.line) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(from, y + 0.5);
  ctx.lineTo(to, y + 0.5);
  ctx.stroke();
}

function fillRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
  ctx.fill();
}

/** `Venta del día 21 jul 2026`, o el rótulo de los productos sueltos */
export function summaryTitle(summary: AccountSummary): string {
  const date = summary.date ? formatDate(summary.date) : null;
  if (summary.kind === 'loose') return date ? `Productos de la cuenta · ${date}` : 'Productos de la cuenta';
  return date ? `Venta del día ${date}` : 'Venta';
}

/** Alto que ocupará el resumen, para crear el canvas del tamaño justo */
export function summaryHeight(summary: AccountSummary): number {
  const productRows = Math.max(summary.products.length, 1);
  const paymentRows = Math.max(summary.payments.length, 1);
  // Margen, cliente, título, separador, rótulo y encabezados de productos
  const header = PADDING + 44 + 30 + 28 + 26 + 24;
  // Total de productos, rótulo y encabezados de pagos
  const middle = 46 + 50 + 24;
  // Total de pagos, aire, caja de la deuda y margen
  const footer = 46 + 24 + DEBT_BOX_HEIGHT + PADDING;
  return header + productRows * ROW_HEIGHT + middle + paymentRows * ROW_HEIGHT + footer;
}

/** Fila vacía de una tabla; devuelve el nuevo `y` */
function drawEmptyRow(ctx: CanvasRenderingContext2D, text: string, y: number): number {
  drawText(ctx, text, LEFT, y + 6, { size: 15, color: COLORS.muted });
  return y + ROW_HEIGHT;
}

function drawHeader(ctx: CanvasRenderingContext2D, summary: AccountSummary, y: number): number {
  ctx.font = `700 30px ${FONT}`;
  drawText(ctx, fitText(ctx, summary.customerName, CONTENT), LEFT, y, { size: 30, weight: 700 });
  y += 44;
  ctx.font = `500 18px ${FONT}`;
  drawText(ctx, fitText(ctx, summaryTitle(summary), CONTENT), LEFT, y, { size: 18, weight: 500, color: COLORS.muted });
  y += 30;
  drawLine(ctx, y);
  return y + 28;
}

function drawProducts(ctx: CanvasRenderingContext2D, summary: AccountSummary, y: number): number {
  drawText(ctx, 'PRODUCTOS', LEFT, y, { size: 14, weight: 700, color: COLORS.blue });
  y += 26;

  const head = { size: 13, weight: 600, color: COLORS.muted };
  drawText(ctx, 'Producto', LEFT + PRODUCT_COLUMNS.name, y, head);
  drawText(ctx, 'Fecha', LEFT + PRODUCT_COLUMNS.date, y, { ...head, align: 'right' });
  drawText(ctx, 'Precio', LEFT + PRODUCT_COLUMNS.unitPrice, y, { ...head, align: 'right' });
  drawText(ctx, 'Cant.', LEFT + PRODUCT_COLUMNS.quantity, y, { ...head, align: 'center' });
  drawText(ctx, 'Subtotal', LEFT + PRODUCT_COLUMNS.subtotal, y, { ...head, align: 'right' });
  y += 20;
  drawLine(ctx, y);
  y += 4;

  if (summary.products.length === 0) y = drawEmptyRow(ctx, 'Sin productos registrados', y);
  for (const product of summary.products) {
    const top = y + 6;
    ctx.font = `500 15px ${FONT}`;
    drawText(ctx, fitText(ctx, product.name, NAME_WIDTH - NAME_GUTTER), LEFT + PRODUCT_COLUMNS.name, top, { size: 15, weight: 500 });
    drawText(ctx, formatDate(product.date), LEFT + PRODUCT_COLUMNS.date, top, { size: 14, color: COLORS.muted, align: 'right' });
    // Los precios de los productos van en negro
    drawText(ctx, formatAmount(summary, product.unitPrice), LEFT + PRODUCT_COLUMNS.unitPrice, top, { size: 15, align: 'right' });
    drawText(ctx, String(product.quantity), LEFT + PRODUCT_COLUMNS.quantity, top, { size: 15, align: 'center' });
    drawText(ctx, formatAmount(summary, product.subtotal), LEFT + PRODUCT_COLUMNS.subtotal, top, { size: 15, weight: 600, align: 'right' });
    y += ROW_HEIGHT;
  }

  drawLine(ctx, y);
  y += 12;
  drawText(ctx, 'Total productos', LEFT, y, { size: 16, weight: 600 });
  drawText(ctx, formatTotal(summary, summary.productsTotal), RIGHT, y, { size: 18, weight: 700, align: 'right' });
  return y + 34;
}

function drawPayments(ctx: CanvasRenderingContext2D, summary: AccountSummary, y: number): number {
  y += 24;
  drawText(ctx, 'PAGOS', LEFT, y, { size: 14, weight: 700, color: COLORS.green });
  y += 26;
  drawText(ctx, 'Fecha', LEFT, y, { size: 13, weight: 600, color: COLORS.muted });
  drawText(ctx, 'Monto', RIGHT, y, { size: 13, weight: 600, color: COLORS.muted, align: 'right' });
  y += 20;
  drawLine(ctx, y);
  y += 4;

  if (summary.payments.length === 0) y = drawEmptyRow(ctx, 'Sin pagos registrados', y);
  for (const payment of summary.payments) {
    drawText(ctx, formatDate(payment.date), LEFT, y + 6, { size: 14, color: COLORS.muted });
    // Los montos abonados van en verde
    drawText(ctx, formatAmount(summary, payment.amount), RIGHT, y + 6, { size: 15, weight: 600, color: COLORS.green, align: 'right' });
    y += ROW_HEIGHT;
  }

  drawLine(ctx, y);
  y += 12;
  drawText(ctx, 'Total pagos', LEFT, y, { size: 16, weight: 600 });
  drawText(ctx, formatTotal(summary, summary.paymentsTotal), RIGHT, y, { size: 18, weight: 700, color: COLORS.green, align: 'right' });
  return y + 34;
}

/**
 * Deuda: la resta a la vista, para que el cliente vea de dónde sale la cifra.
 * Roja mientras quede algo por pagar, verde cuando está en cero.
 */
function drawDebt(ctx: CanvasRenderingContext2D, summary: AccountSummary, y: number) {
  const settled = summary.debt <= 0;
  const top = y + 24;
  const innerLeft = LEFT + 24;
  const innerRight = RIGHT - 24;

  ctx.fillStyle = settled ? COLORS.greenSoft : COLORS.redSoft;
  fillRoundedRect(ctx, LEFT, top, CONTENT, DEBT_BOX_HEIGHT, 12);

  // Minuendo: lo que costaron los productos
  drawText(ctx, 'Total productos', innerLeft, top + 20, { size: 15, weight: 500 });
  drawText(ctx, formatTotal(summary, summary.productsTotal), innerRight, top + 19, { size: 17, weight: 600, align: 'right' });
  // Sustraendo: lo que ya abonó
  drawText(ctx, 'Total pagos', innerLeft, top + 52, { size: 15, weight: 500, color: COLORS.green });
  drawText(ctx, `- ${formatTotal(summary, summary.paymentsTotal)}`, innerRight, top + 51, { size: 17, weight: 600, color: COLORS.green, align: 'right' });

  drawLine(ctx, top + 84, innerLeft, innerRight, settled ? COLORS.greenLine : COLORS.redLine);

  const color = settled ? COLORS.green : COLORS.red;
  drawText(ctx, settled ? 'Deuda saldada' : 'Saldo pendiente', innerLeft, top + 104, { size: 17, weight: 700, color });
  drawText(ctx, formatTotal(summary, summary.debt), innerRight, top + 99, { size: 26, weight: 700, color, align: 'right' });
}

/** Pinta el resumen completo en un contexto ya escalado */
export function drawSummary(ctx: CanvasRenderingContext2D, summary: AccountSummary) {
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, WIDTH, summaryHeight(summary));

  let y = drawHeader(ctx, summary, PADDING);
  y = drawProducts(ctx, summary, y);
  y = drawPayments(ctx, summary, y);
  drawDebt(ctx, summary, y);
}

/** Dibuja el resumen y devuelve el PNG. Solo en el navegador: usa `document` y `canvas.toBlob` */
export function renderSummaryPng(summary: AccountSummary): Promise<Blob> {
  const height = summaryHeight(summary);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error(ERROR));
  ctx.scale(SCALE, SCALE);
  drawSummary(ctx, summary);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(ERROR))), 'image/png');
  });
}

/** `resumen-ana-perez-2026-11-30.png` */
export function summaryFileName(summary: AccountSummary, now = new Date()): string {
  const slug = summary.customerName
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/(^-|-$)/g, '');
  return `resumen-${slug || 'cliente'}-${now.toISOString().slice(0, 10)}.png`;
}

/** Mensaje que acompaña la imagen al compartirla */
export function summaryShareText(summary: AccountSummary): string {
  const debt =
    summary.debt > 0 ? `Saldo pendiente: ${formatTotal(summary, summary.debt)}.` : 'La compra queda al día, sin saldo pendiente.';
  return `Hola ${summary.customerName}, este es el resumen de tu ${summaryTitle(summary).toLowerCase()}. ${debt}`;
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
