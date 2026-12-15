const test = require('node:test');
const assert = require('node:assert/strict');
const Excel = require('exceljs');
const { template, parseWorkbook, normalizeRows } = require('../src/services/lotWorkbook');

async function fixture() {
  const book = new Excel.Workbook();
  await book.xlsx.load(await template());
  return book;
}
test('template round trip preserves lot codes and Excel dates', async () => {
  const book = await fixture();
  book.worksheets[0].addRow(['0002','Project',7,23,new Date('2026-02-14T00:00:00Z')]);
  const [row] = await parseWorkbook(await book.xlsx.writeBuffer());
  assert.equal(row.LotID,'0002');
  assert.equal(row.ReceivedDate,'2026-02-14');
  assert.equal(row.ItemCategory,'NVL');
});
test('missing required and repeated columns are rejected', async () => {
  const book = await fixture();
  const sheet = book.worksheets[0];
  sheet.getCell('B1').value = 'lot code';
  await assert.rejects(parseWorkbook(await book.xlsx.writeBuffer()),/Trùng/);
  sheet.getCell('B1').value = 'Unknown';
  await assert.rejects(parseWorkbook(await book.xlsx.writeBuffer()),/ProjectCode/);
});
test('reject formulas and ambiguous workbooks', async () => {
  const book = await fixture();
  book.worksheets[0].getCell('D2').value = { formula: '1+1', result: 2 };
  await assert.rejects(parseWorkbook(await book.xlsx.writeBuffer()),/công thức/);
  book.addWorksheet('Second').addRow(['another']);
  await assert.rejects(parseWorkbook(await book.xlsx.writeBuffer()),/một trang/);
});
test('row normalization discards client verdicts and detects duplicate line numbers', () => {
  assert.equal(normalizeRows([{ line:5, problem:'bad', LotID:' TEST ' }])[0].problem, undefined);
  assert.throws(() => normalizeRows([{line:2},{line:2}]));
  assert.throws(() => normalizeRows([]));
  assert.throws(() => normalizeRows([{line:3,Quantity:{}}]));
});

test('reject a renamed non-Excel upload', async () => {
  await assert.rejects(parseWorkbook(Buffer.from('plain text')),/xlsx/);
});
test('Excel serial dates work even when the sheet stores them as numbers', async () => {
  const book = await fixture();
  const sheet = book.worksheets[0];
  sheet.addRow(['001','Project',7,23,46067]);
  sheet.getCell('E2').numFmt = 'General';
  const [row] = await parseWorkbook(await book.xlsx.writeBuffer());
  assert.equal(row.ReceivedDate,'2026-02-14');
});
