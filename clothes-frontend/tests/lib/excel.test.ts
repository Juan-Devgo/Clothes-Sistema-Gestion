import { describe, expect, test } from 'bun:test';
import ExcelJS from 'exceljs';
import { buildWorkbook, readWorkbook, textCell, timestampedName, type ExcelSpec } from '@/lib/excel';

interface Person {
  firstName: string;
  phone: string | null;
  age: number;
}

const spec: ExcelSpec<Person> = {
  entity: 'Cliente',
  plural: 'clientes',
  columns: [
    { header: 'Nombre', key: 'firstName' },
    { header: 'Teléfono', key: 'phone' },
    { header: 'Edad', key: 'age', value: (row) => row.age, parse: (cell) => (cell === undefined ? null : Number(cell)) },
  ],
};

const fileOf = async (blob: Blob, name = 'x.xlsx') => new File([await blob.arrayBuffer()], name);

describe('excel', () => {
  test('lo que se descarga se vuelve a leer igual (estructura de la plantilla)', async () => {
    const blob = await buildWorkbook(spec, [
      { firstName: 'Ana', phone: '+573001112233', age: 30 },
      { firstName: 'Beto', phone: null, age: 41 },
    ]);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const sheet = workbook.worksheets[0]!;
    expect(sheet.getCell('B1').value).toBe('Tipo de Registro');
    expect(sheet.getCell('B2').value).toBe('Cliente');
    expect(sheet.getCell('C2').value).toBe('Nombre');
    expect(sheet.getCell('A3').value).toBe(1);
    expect(sheet.getCell('C3').value).toBe('Ana');

    expect(await readWorkbook(spec, await fileOf(blob))).toEqual([
      { firstName: 'Ana', phone: '+573001112233', age: 30 },
      { firstName: 'Beto', phone: null, age: 41 },
    ]);
  });

  test('la plantilla vacía no trae filas', async () => {
    expect(await readWorkbook(spec, await fileOf(await buildWorkbook(spec, [])))).toEqual([]);
  });

  test('hoja simple: encabezados en la fila 1, en otro orden; las columnas que faltan no se mandan', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('x');
    sheet.addRow(['TELÉFONO', 'Nombre', 'Otra']);
    sheet.addRow(['+573001112233', 'Ana', 'ignorada']);
    sheet.addRow([]);
    sheet.addRow(['', 'Después del vacío']);
    const blob = new Blob([await workbook.xlsx.writeBuffer()]);

    expect(await readWorkbook(spec, await fileOf(blob))).toEqual([{ phone: '+573001112233', firstName: 'Ana' }]);
  });

  test('CSV con comillas', async () => {
    const csv = new File(['Nombre,Teléfono\n"Pérez, Ana",+573001112233\n"Dice ""hola""",\n'], 'datos.csv');

    expect(await readWorkbook(spec, csv)).toEqual([
      { firstName: 'Pérez, Ana', phone: '+573001112233' },
      { firstName: 'Dice "hola"', phone: null },
    ]);
  });

  test('sin columnas reconocidas o con otro formato avisa', async () => {
    await expect(readWorkbook(spec, new File(['a,b\n1,2'], 'x.csv'))).rejects.toThrow('No se encontraron columnas reconocidas');
    await expect(readWorkbook(spec, new File(['x'], 'datos.pdf'))).rejects.toThrow('Formato no soportado. Use archivos .xlsx o .csv');
  });

  test('textCell recorta y deja vacíos en null', () => {
    expect(textCell('  Ana ')).toBe('Ana');
    expect(textCell('   ')).toBeNull();
    expect(textCell(undefined)).toBeNull();
    expect(textCell(12)).toBe('12');
  });

  test('nombre del archivo con fecha y hora', () => {
    expect(timestampedName('Clientes', new Date(2026, 10, 30, 15, 4, 5))).toMatch(/^clientes 30-11-2026 03-04-05-P\.M\.xlsx$/);
  });
});
