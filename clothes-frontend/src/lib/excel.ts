/**
 * Excel de las cargas y descargas masivas, con la estructura de las plantillas
 * de la app anterior:
 *
 * | fila | A           | B                | C en adelante          |
 * |------|-------------|------------------|------------------------|
 * | 1    | (título)    | Tipo de Registro | Registros de <plural>  |
 * | 2    |             | <entidad>        | encabezados            |
 * | 3+   | 1, 2, 3…    |                  | datos                  |
 *
 * Al leer se buscan los encabezados en las primeras filas, así también sirve
 * una hoja simple con los encabezados en la fila 1. También se aceptan CSV.
 * `exceljs` se carga solo al usarlo.
 */
import type { Cell, Workbook } from 'exceljs';

export interface ExcelColumn<R> {
  /** Encabezado en la hoja: `Nombre` */
  header: string;
  /** Campo de la API: `firstName` */
  key: string;
  /** Valor de la celda al descargar; por defecto `row[key]` */
  value?: (row: R) => unknown;
  /** Valor para la API al cargar; por defecto el texto de la celda (vacío → `null`) */
  parse?: (cell: unknown) => unknown;
  width?: number;
}

export interface ExcelSpec<R> {
  /** `Cliente` (celda B2) */
  entity: string;
  /** `clientes`: título y nombre del archivo */
  plural: string;
  columns: readonly ExcelColumn<R>[];
  /** Ajuste de cada fila leída que depende de varias columnas */
  prepare?: (record: Record<string, unknown>) => Record<string, unknown>;
}

const HEADER_ROW = 2;
const FIRST_DATA_ROW = 3;
const FIRST_DATA_COL = 3;
/** Filas donde se buscan los encabezados al leer */
const HEADER_SEARCH_ROWS = 5;

const PINK = 'FFF7D2E0';

async function newWorkbook(): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  return new ExcelJS.Workbook();
}

/** Texto de una celda de exceljs (fórmulas, enlaces, texto enriquecido, fechas) */
function cellValue(cell: Cell): unknown {
  const value = cell.value;
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('result' in value) return value.result;
    if ('text' in value) return value.text;
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('hyperlink' in value) return value.hyperlink;
  }
  return value;
}

/** Vacío o solo espacios → `null`; el resto, recortado */
export function textCell(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/** Valor de una columna para mostrar o descargar */
export function columnValue<R>(column: ExcelColumn<R>, row: R): unknown {
  return column.value ? column.value(row) : (row as Record<string, unknown>)[column.key];
}

/** Libro con los registros (o vacío: la plantilla) */
export async function buildWorkbook<R>(spec: ExcelSpec<R>, rows: readonly R[]): Promise<Blob> {
  const workbook = await newWorkbook();
  const sheet = workbook.addWorksheet(spec.plural);
  const lastCol = FIRST_DATA_COL + spec.columns.length - 1;

  sheet.getCell(1, 2).value = 'Tipo de Registro';
  sheet.getCell(1, FIRST_DATA_COL).value = `Registros de ${spec.plural}`;
  if (lastCol > FIRST_DATA_COL) sheet.mergeCells(1, FIRST_DATA_COL, 1, lastCol);
  sheet.getCell(HEADER_ROW, 2).value = spec.entity;

  spec.columns.forEach((column, index) => {
    const cell = sheet.getCell(HEADER_ROW, FIRST_DATA_COL + index);
    cell.value = column.header;
    sheet.getColumn(FIRST_DATA_COL + index).width = column.width ?? Math.max(14, column.header.length + 4);
  });
  for (const rowNumber of [1, HEADER_ROW]) {
    const row = sheet.getRow(rowNumber);
    row.font = { bold: true };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PINK } };
  }

  rows.forEach((record, index) => {
    const rowNumber = FIRST_DATA_ROW + index;
    sheet.getCell(rowNumber, 1).value = index + 1;
    spec.columns.forEach((column, col) => {
      sheet.getCell(rowNumber, FIRST_DATA_COL + col).value = (columnValue(column, record) ?? null) as never;
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

type Grid = unknown[][];

function toRecords<R>(spec: ExcelSpec<R>, grid: Grid): Record<string, unknown>[] {
  const byHeader = new Map(spec.columns.map((column) => [column.header.toLowerCase(), column]));
  const headerIndex = grid
    .slice(0, HEADER_SEARCH_ROWS)
    .findIndex((row) => row.some((cell) => byHeader.has(String(cell ?? '').trim().toLowerCase())));
  if (headerIndex === -1) {
    throw new Error(
      'No se encontraron columnas reconocidas en la plantilla. Verifique que los nombres de las columnas coincidan con la plantilla esperada.',
    );
  }

  const columns = (grid[headerIndex] ?? [])
    .map((cell, index) => ({ index, column: byHeader.get(String(cell ?? '').trim().toLowerCase()) }))
    .filter((entry): entry is { index: number; column: ExcelColumn<R> } => entry.column !== undefined);

  const records: Record<string, unknown>[] = [];
  for (const row of grid.slice(headerIndex + 1)) {
    const raw = columns.map(({ index }) => row[index]);
    // La primera fila sin datos termina la tabla, como en la app anterior.
    if (raw.every((value) => textCell(value) === null)) break;
    const record = Object.fromEntries(
      columns.map(({ column }, i) => [column.key, column.parse ? column.parse(raw[i]) : textCell(raw[i])]),
    );
    records.push(spec.prepare ? spec.prepare(record) : record);
  }
  return records;
}

/** Una línea de CSV: comas, comillas dobles y `""` como comilla escapada */
function csvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

async function readGrid(file: File): Promise<Grid> {
  if (file.name.toLowerCase().endsWith('.csv')) {
    return (await file.text()).split(/\r?\n/).map(csvLine);
  }
  const workbook = await newWorkbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('El archivo no contiene hojas de cálculo.');
  const grid: Grid = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] = cellValue(cell);
    });
    grid[rowNumber - 1] = cells;
  });
  return Array.from(grid, (row) => row ?? []);
}

export const SUPPORTED_FILE = 'Formato no soportado. Use archivos .xlsx o .csv';

/** Filas del archivo como objetos con los campos de la API */
export async function readWorkbook<R>(spec: ExcelSpec<R>, file: File): Promise<Record<string, unknown>[]> {
  const name = file.name.toLowerCase();
  if (!name.endsWith('.xlsx') && !name.endsWith('.csv')) throw new Error(SUPPORTED_FILE);
  return toRecords(spec, await readGrid(file));
}

/** `clientes 30-11-2026 03-15-20-P.M.xlsx`, como la app anterior */
export function timestampedName(label: string, now = new Date()): string {
  const date = now.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).replaceAll('/', '-');
  const time = now
    .toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replace(/a\.\s?m\.?/i, 'A.M')
    .replace(/p\.\s?m\.?/i, 'P.M')
    .replace(' ', '-')
    .replaceAll(':', '-');
  return `${label.toLowerCase()} ${date} ${time}.xlsx`;
}

/** Descarga un archivo generado en el navegador */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
