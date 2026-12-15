const Excel = require('exceljs');
const yauzl = require('yauzl');
const { randomUUID } = require('node:crypto');

const headers = {
  LotID: ['lot','lotcode','malo'], ProjectCode: ['project','maduan'], MaterialID: ['mavattu'],
  Quantity: ['qty','shipmentqty','soluong'], ReceivedDate: ['ngaynhap','receivedate'],
  Location: ['vitri'], BuildCode: ['build'], ItemCategory: ['nhom'],
};
const fields = Object.keys(headers);
const required = fields.slice(0,5);
const maxRows = 10000;
const key = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

async function template() {
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('Inventory');
  sheet.columns = fields.map(header => ({ header, width: 22 }));
  sheet.getRow(1).font = { bold: true };
  sheet.getColumn(5).numFmt = 'yyyy-mm-dd';
  for (const index of [1,2,3,6,7,8]) sheet.getColumn(index).numFmt = '@';
  return book.xlsx.writeBuffer();
}
// Bound expanded workbook size before ExcelJS constructs the document in memory.
function checkArchive(buffer) {
  return new Promise((resolve,reject) => {
    const fail = message => reject(Object.assign(new Error(message), { status:400 }));
    yauzl.fromBuffer(buffer,{ lazyEntries:true },(err,zip) => {
      if (err) return fail('Không đọc được tệp .xlsx.');
      let bytes = 0;
      zip.on('error',() => fail('Tệp Excel bị lỗi.'));
      zip.on('end',resolve);
      zip.on('entry',entry => {
        bytes += entry.uncompressedSize;
        if (bytes > 40*1024*1024 || zip.entryCount > 1000) {
          zip.close();
          return fail('Tệp quá lớn sau khi giải nén. Hãy tách thành các tệp nhỏ hơn.');
        }
        zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

async function parseWorkbook(buffer) {
  await checkArchive(buffer);
  const book = new Excel.Workbook();
  await book.xlsx.load(buffer).catch(() => invalid('Không đọc được tệp .xlsx.'));
  const sheets = book.worksheets.filter(sheet => sheet.actualRowCount);
  if (sheets.length !== 1) invalid('Chọn tệp có đúng một trang dữ liệu.');
  const sheet = sheets[0];
  const columns = {};
  sheet.getRow(1).eachCell((cell, index) => {
    const field = fields.find(f => [key(f), ...headers[f]].includes(key(cell.text)));
    if (!field) return;
    if (columns[field]) invalid('Trùng cột ' + field);
    columns[field] = index;
  });
  const missing = required.filter(f => !columns[f]);
  if (missing.length) invalid('Thiếu cột ' + missing.join(', '));
  const rows = [];
  sheet.eachRow((row, line) => {
    if (line === 1) return;
    const item = { line };
    for (const field of fields) {
      if (!columns[field]) continue;
      const cell = row.getCell(columns[field]);
      if (cell.formula || cell.type === Excel.ValueType.Formula) invalid('Hãy dán giá trị thay cho công thức ở dòng ' + line);
      let value = cell.value;
      if (field === 'ReceivedDate' && typeof value === 'number' && value > 0 && value < 2958466) {
        const serial = Math.floor(value);
        const epoch = book.properties.date1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,serial < 60 ? 31 : 30);
        value = new Date(epoch + serial * 86400000);
      }
      item[field] = value instanceof Date ? value.toISOString().slice(0,10) : String(cell.text ?? '').trim();
    }
    if (fields.some(f => item[f])) rows.push(item);
    if (rows.length > maxRows) invalid('Tối đa 10.000 dòng mỗi lần nhập.');
  });
  return normalizeRows(rows);
}
function normalizeRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > maxRows) invalid('Cần từ 1 đến 10.000 dòng.');
  const lines = new Set();
  return rows.map(item => {
    if (!Number.isSafeInteger(item?.line) || item.line < 2 || item.line > 1048576 || lines.has(item.line)) invalid('Số dòng không hợp lệ.');
    lines.add(item.line);
    const row = { line: item.line };
    for (const field of fields) {
      const raw = item[field] ?? '';
      if (!['string','number'].includes(typeof raw) || String(raw).length > 255) invalid('Ô không hợp lệ tại dòng ' + item.line);
      row[field] = String(raw).trim();
    }
    row.ItemCategory = row.ItemCategory.toUpperCase() || 'NVL';
    return row;
  });
}

// Read and commit share a single SQL validation pass. Recheck inside a serializable transaction on commit.
async function review(pool, sql, input, uid, commit = false) {
  const rows = normalizeRows(input);
  const batch = randomUUID();
  const tx = commit ? new sql.Transaction(pool) : null;
  if (tx) await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const req = new sql.Request(tx || pool)
      .input('Payload',sql.NVarChar(sql.MAX),JSON.stringify(rows))
      .input('Uid',sql.Int,uid).input('Batch',sql.NVarChar(64),batch);
    const result = await req.query(`
      SET NOCOUNT ON;
      SELECT j.*, COUNT(*) OVER (PARTITION BY LotID) AS copies,
        p.pid,b.bid,m.MaterialName,m.VendorId,m.Config
      INTO #review
      FROM OPENJSON(@Payload) WITH (
        line int, LotID nvarchar(255), ProjectCode nvarchar(255), MaterialID nvarchar(255),
        Quantity nvarchar(255), ReceivedDate nvarchar(255), Location nvarchar(255),
        BuildCode nvarchar(255), ItemCategory nvarchar(255)
      ) j
      OUTER APPLY (SELECT MIN(ProjectId) pid FROM dbo.Projects WHERE ProjectCode=j.ProjectCode HAVING COUNT(*)=1) p
      OUTER APPLY (SELECT MIN(BuildId) bid FROM dbo.Builds WHERE ProjectId=p.pid AND BuildCode=j.BuildCode AND j.BuildCode<>'' HAVING COUNT(*)=1) b
      LEFT JOIN dbo.Materials m ON m.MaterialID=TRY_CONVERT(int,j.MaterialID);
      SELECT r.line, r.MaterialName,
        CONCAT_WS(N' · ',
          CASE WHEN LotID='' THEN N'Thiếu mã lô' WHEN copies>1 THEN N'Trùng trong tệp' END,
          CASE WHEN EXISTS(SELECT 1 FROM dbo.InventoryLots l ${commit ? 'WITH (UPDLOCK,HOLDLOCK)' : ''} WHERE l.Lot_ID=r.LotID) THEN N'Lô đã tồn tại' END,
          CASE WHEN ProjectCode='' OR pid IS NULL THEN N'Kiểm tra ProjectCode' END,
          CASE WHEN BuildCode<>'' AND bid IS NULL THEN N'Build không thuộc dự án' END,
          CASE WHEN MaterialName IS NULL OR MaterialID LIKE '%[^0-9]%' OR MaterialID='' THEN N'Kiểm tra MaterialID' END,
          CASE WHEN ISNULL(TRY_CONVERT(int,Quantity),0)<=0 OR Quantity LIKE '%[^0-9]%' THEN N'Số lượng phải là số nguyên dương' END,
          CASE WHEN ISNULL(CONVERT(char(10),TRY_CONVERT(date,ReceivedDate,23),23),'invalid')<>ReceivedDate OR LEN(ReceivedDate)<>10 THEN N'Ngày phải là YYYY-MM-DD' END,
          CASE WHEN LEN(Location)>100 THEN N'Vị trí quá dài' END,
          CASE WHEN ItemCategory NOT IN ('NVL','SMT','TRAY','SPARE_PART') THEN N'Nhóm không hợp lệ' END
        ) AS problem
      INTO #checks FROM #review r;
      SELECT * FROM #checks ORDER BY line;
      ${commit ? `
      IF NOT EXISTS(SELECT 1 FROM #checks WHERE problem<>'')
      BEGIN
        INSERT dbo.InventoryLots (Lot_ID,ProjectId,BuildId,MaterialID,VendorId,Config,StockQty,ShipmentQty,ReceivedDate,Location,ItemCategory,SourceKey,SourceTable,SourceStagingID,ImportBatchId)
        SELECT LotID,pid,bid,CONVERT(int,MaterialID),VendorId,LEFT(Config,100),CONVERT(int,Quantity),CONVERT(int,Quantity),
          CONVERT(date,ReceivedDate,23),NULLIF(Location,''),ItemCategory,'excel_lots',CONCAT('Excel_',@Batch),line,@Batch FROM #review;
        INSERT dbo.InventoryTransactions (TransactionType,ReferenceNo,Quantity,ConfirmedQty,LotRecordId,ProjectId,BuildID,MaterialID,CreatedBy,TransactionDate,ImportBatchId,SourceTable,SourceStagingID)
        SELECT 'INBOUND',CONCAT('XLS-',@Batch),StockQty,StockQty,LotRecordId,ProjectId,BuildId,MaterialID,@Uid,ReceivedDate,@Batch,SourceTable,SourceStagingID
        FROM dbo.InventoryLots WHERE ImportBatchId=@Batch;
        IF @@ROWCOUNT <> (SELECT COUNT(*) FROM #review) THROW 50001,'Inventory journal count mismatch',1;
      END;` : ''}
      DROP TABLE #checks, #review;
    `);
    const checks = result.recordset;
    if (checks.length !== rows.length) throw new Error('Invalid validation count');
    const byLine = new Map(checks.map(c => [c.line,c]));
    const reviewed = rows.map(row => ({ ...row, ...byLine.get(row.line) }));
    const errors = reviewed.filter(row => row.problem).length;
    if (tx && errors) await tx.rollback();
    if (tx && !errors) await tx.commit();
    return { rows: reviewed, errors, batch: commit && !errors ? batch : null };
  } catch (error) {
    if (tx) await tx.rollback().catch(() => {});
    throw error;
  }
}
module.exports = { template, parseWorkbook, normalizeRows, review };
