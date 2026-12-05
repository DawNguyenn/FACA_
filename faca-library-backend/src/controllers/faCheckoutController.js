const { sql, poolPromise } = require('../config/db');

const existingColsCache = new Map();

async function getTableColumns(transaction, tableName) {
  if (existingColsCache.has(tableName)) {
    return existingColsCache.get(tableName);
  }
  const res = await new sql.Request(transaction)
    .input('TableName', sql.VarChar(128), tableName)
    .query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = @TableName;
    `);
  const cols = new Set((res.recordset || []).map((r) => r.COLUMN_NAME));
  existingColsCache.set(tableName, cols);
  return cols;
}

/**
 * POST /api/warehouse/fa-checkout
 * Xuất mẫu từ lô kho (STOCK hoặc DEFECT) sang trạng thái đang phân tích FA (InAnalysisQty)
 */
async function createFaCheckout(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const {
      lotId,
      sourceBucket,
      quantity,
      issueId = null,
      newSymptom = null,
      note = null,
      requesterName = null,
      sampleType = null,
      modelName = null,
      barcode = null,
      config = null,
      referenceNo = null,
    } = req.body;

    const performedBy = req.user?.userId;
    if (!performedBy) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng' });
    }

    const numericLotId = Number(lotId);
    const qtyNum = Number(quantity);

    if (!numericLotId || Number.isNaN(numericLotId) || !sourceBucket || Number.isNaN(qtyNum)) {
      return res.status(400).json({ success: false, message: 'Thiếu hoặc sai tham số đầu vào' });
    }

    if (sourceBucket !== 'STOCK' && sourceBucket !== 'DEFECT') {
      return res.status(400).json({
        success: false,
        message: "sourceBucket không hợp lệ (chỉ chấp nhận 'STOCK' hoặc 'DEFECT')",
      });
    }

    if (qtyNum <= 0) {
      return res.status(400).json({ success: false, message: 'Số lượng xuất FA phải lớn hơn 0' });
    }

    await transaction.begin();

    const txCols = await getTableColumns(transaction, 'InventoryTransactions');

    const lotCheck = await new sql.Request(transaction)
      .input('LotId', sql.Int, numericLotId)
      .query(`
        SELECT
          il.LotRecordId AS InventoryLotID,
          il.Lot_ID AS LotCode,
          il.MaterialID,
          il.BuildID,
          il.StockQty,
          il.DefectQty,
          il.InAnalysisQty,
          m.MaterialName,
          b.BuildCode
        FROM dbo.InventoryLots il
        LEFT JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
        LEFT JOIN dbo.Builds b ON b.BuildID = il.BuildID
        WHERE il.LotRecordId = @LotId;
      `);

    if (!lotCheck.recordset || lotCheck.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy lô tồn kho' });
    }

    const lot = lotCheck.recordset[0];
    const currentStock = Number(lot.StockQty || 0);
    const currentDefect = Number(lot.DefectQty || 0);
    const currentInAnalysis = Number(lot.InAnalysisQty || 0);

    const prevBucketQty = sourceBucket === 'STOCK' ? currentStock : currentDefect;
    if (prevBucketQty < qtyNum) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Tồn kho ${sourceBucket} không đủ (khả dụng: ${prevBucketQty}, yêu cầu: ${qtyNum})`,
      });
    }

    let finalIssueId = issueId ? Number(issueId) : null;
    if (newSymptom && String(newSymptom).trim() && !finalIssueId) {
      const issueResult = await new sql.Request(transaction)
        .input('Symptom', sql.NVarChar(500), String(newSymptom).trim())
        .input('ReportedBy', sql.Int, performedBy)
        .query(`
          INSERT INTO dbo.issues (Symptom, ReportedBy, Status)
          VALUES (@Symptom, @ReportedBy, 'OPEN');
          SELECT CAST(SCOPE_IDENTITY() AS INT) AS NewIssueId;
        `);
      finalIssueId = issueResult.recordset[0].NewIssueId;
    }

    let newStockQty = currentStock;
    let newDefectQty = currentDefect;
    const newInAnalysisQty = currentInAnalysis + qtyNum;

    if (sourceBucket === 'STOCK') {
      newStockQty = currentStock - qtyNum;
      await new sql.Request(transaction)
        .input('LotId', sql.Int, numericLotId)
        .input('NewStockQty', sql.Decimal(18, 4), newStockQty)
        .input('NewInAnalysisQty', sql.Decimal(18, 4), newInAnalysisQty)
        .query(`
          UPDATE dbo.InventoryLots
          SET StockQty = @NewStockQty,
              InAnalysisQty = @NewInAnalysisQty
          WHERE InventoryLotID = @LotId;
        `);
    } else {
      newDefectQty = currentDefect - qtyNum;
      await new sql.Request(transaction)
        .input('LotId', sql.Int, numericLotId)
        .input('NewDefectQty', sql.Decimal(18, 4), newDefectQty)
        .input('NewInAnalysisQty', sql.Decimal(18, 4), newInAnalysisQty)
        .query(`
          UPDATE dbo.InventoryLots
          SET DefectQty = @NewDefectQty,
              InAnalysisQty = @NewInAnalysisQty
          WHERE InventoryLotID = @LotId;
        `);
    }

    const newBucketQty = sourceBucket === 'STOCK' ? newStockQty : newDefectQty;
    const refNo =
      (referenceNo || '').trim() ||
      `FA-OUT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${numericLotId}`;
    const lotKey = `${lot.MaterialID || 0}-${lot.BuildID || 0}-${lot.LotCode || numericLotId}`;

    const metaParts = [
      requesterName ? `Requester: ${requesterName}` : '',
      modelName ? `Model: ${modelName}` : '',
      sampleType ? `Type: ${sampleType}` : '',
      barcode ? `Barcode: ${barcode}` : '',
      config ? `Config: ${config}` : '',
      note ? String(note).trim() : '',
    ].filter(Boolean);
    const mergedNote = metaParts.join(' | ') || `FA checkout (${sourceBucket})`;

    const txReq = new sql.Request(transaction)
      .input('InventoryLotID', sql.Int, numericLotId)
      .input('TransactionType', sql.VarChar(20), 'OUT_FA_ANALYSIS')
      .input('Quantity', sql.Decimal(18, 4), qtyNum)
      .input('Note', sql.NVarChar(500), mergedNote)
      .input('CreatedBy', sql.Int, performedBy);

    const insertCols = [
      'InventoryLotID',
      'TransactionType',
      'Quantity',
      'Note',
      'CreatedBy',
    ];
    const insertVals = [
      '@InventoryLotID',
      '@TransactionType',
      '@Quantity',
      '@Note',
      '@CreatedBy',
    ];

    const optionalFields = [
      ['SourceBucket', sql.VarChar(10), sourceBucket],
      ['IssueId', sql.Int, finalIssueId],
      ['EmployeeID', sql.Int, performedBy],
      ['ReferenceNo', sql.NVarChar(60), refNo],
      ['RequesterName', sql.NVarChar(150), requesterName || null],
      ['SampleType', sql.NVarChar(100), sampleType || null],
      ['ModelName', sql.NVarChar(150), modelName || null],
      ['Barcode', sql.NVarChar(100), barcode || null],
      ['Config', sql.NVarChar(150), config || null],
      ['LotKey', sql.NVarChar(100), lotKey],
      ['LotCode', sql.NVarChar(50), lot.LotCode || null],
      ['MaterialID', sql.Int, lot.MaterialID || null],
      ['MaterialName', sql.NVarChar(200), lot.MaterialName || null],
      ['BuildID', sql.Int, lot.BuildID || null],
      ['BuildCode', sql.NVarChar(50), lot.BuildCode || null],
      ['PreviousQty', sql.Decimal(18, 4), prevBucketQty],
      ['NewQty', sql.Decimal(18, 4), newBucketQty],
    ];

    for (const [colName, sqlType, val] of optionalFields) {
      if (txCols.has(colName)) {
        txReq.input(colName, sqlType, val);
        insertCols.push(colName);
        insertVals.push(`@${colName}`);
      }
    }

    if (txCols.has('TransactionDate')) {
      insertCols.push('TransactionDate');
      insertVals.push('GETDATE()');
    }
    if (txCols.has('CreatedAt')) {
      insertCols.push('CreatedAt');
      insertVals.push('GETDATE()');
    }

    await txReq.query(`
      INSERT INTO dbo.InventoryTransactions (${insertCols.join(', ')})
      VALUES (${insertVals.join(', ')});
    `);

    await transaction.commit();

    return res.status(200).json({
      success: true,
      message: 'FA Checkout thành công',
      data: {
        InventoryLotID: numericLotId,
        LotCode: lot.LotCode,
        SourceBucket: sourceBucket,
        Quantity: qtyNum,
        StockQty: newStockQty,
        DefectQty: newDefectQty,
        InAnalysisQty: newInAnalysisQty,
        IssueId: finalIssueId,
        ReferenceNo: refNo,
      },
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // bỏ qua nếu transaction chưa mở hoặc đã rollback
    }
    console.error('Create FA checkout error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { createFaCheckout };