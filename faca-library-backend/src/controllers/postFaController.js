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
 * POST /api/warehouse/post-fa
 * Cập nhật kết quả sau phân tích FA: DESTROYED (chuyển sang ScrappedQty) hoặc RETURNED (trả về StockQty)
 */
async function createPostFaUpdate(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const {
      lotId,
      quantity,
      result,
      note = null,
      requesterName = null,
      modelName = null,
      sampleType = null,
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

    if (!numericLotId || Number.isNaN(numericLotId) || Number.isNaN(qtyNum) || !result) {
      return res.status(400).json({ success: false, message: 'Thiếu hoặc sai thông tin đầu vào' });
    }

    if (result !== 'DESTROYED' && result !== 'RETURNED') {
      return res.status(400).json({
        success: false,
        message: "result không hợp lệ (chỉ chấp nhận 'DESTROYED' hoặc 'RETURNED')",
      });
    }

    if (qtyNum <= 0) {
      return res.status(400).json({ success: false, message: 'Số lượng cập nhật phải lớn hơn 0' });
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
          il.ScrappedQty,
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
    const currentInAnalysis = Number(lot.InAnalysisQty || 0);
    const currentScrapped = Number(lot.ScrappedQty || 0);

    if (currentInAnalysis < qtyNum) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Số lượng đang phân tích (InAnalysisQty) không đủ (khả dụng: ${currentInAnalysis}, yêu cầu: ${qtyNum})`,
      });
    }

    const newInAnalysisQty = currentInAnalysis - qtyNum;
    let newStockQty = currentStock;
    let newScrappedQty = currentScrapped;
    let txType = 'RETURN_TO_LAB';
    let prevTargetQty = currentStock;
    let newTargetQty = currentStock;

    if (result === 'DESTROYED') {
      txType = 'SCRAP_DESTROYED';
      prevTargetQty = currentScrapped;
      newScrappedQty = currentScrapped + qtyNum;
      newTargetQty = newScrappedQty;

      await new sql.Request(transaction)
        .input('LotId', sql.Int, numericLotId)
        .input('NewInAnalysisQty', sql.Decimal(18, 4), newInAnalysisQty)
        .input('NewScrappedQty', sql.Decimal(18, 4), newScrappedQty)
        .query(`
          UPDATE dbo.InventoryLots
          SET InAnalysisQty = @NewInAnalysisQty,
              ScrappedQty = @NewScrappedQty
          WHERE InventoryLotID = @LotId;
        `);
    } else {
      txType = 'RETURN_TO_LAB';
      prevTargetQty = currentStock;
      newStockQty = currentStock + qtyNum;
      newTargetQty = newStockQty;

      await new sql.Request(transaction)
        .input('LotId', sql.Int, numericLotId)
        .input('NewInAnalysisQty', sql.Decimal(18, 4), newInAnalysisQty)
        .input('NewStockQty', sql.Decimal(18, 4), newStockQty)
        .query(`
          UPDATE dbo.InventoryLots
          SET InAnalysisQty = @NewInAnalysisQty,
              StockQty = @NewStockQty
          WHERE InventoryLotID = @LotId;
        `);
    }

    const refNo =
      (referenceNo || '').trim() ||
      `FA-POST-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${numericLotId}`;
    const lotKey = `${lot.MaterialID || 0}-${lot.BuildID || 0}-${lot.LotCode || numericLotId}`;

    const metaParts = [
      requesterName ? `Requester: ${requesterName}` : '',
      modelName ? `Model: ${modelName}` : '',
      sampleType ? `Type: ${sampleType}` : '',
      barcode ? `Barcode: ${barcode}` : '',
      config ? `Config: ${config}` : '',
      note ? String(note).trim() : '',
    ].filter(Boolean);
    const mergedNote = metaParts.join(' | ') || `Post-FA (${result})`;

    const txReq = new sql.Request(transaction)
      .input('InventoryLotID', sql.Int, numericLotId)
      .input('TransactionType', sql.VarChar(20), txType)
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
      ['PreviousQty', sql.Decimal(18, 4), prevTargetQty],
      ['NewQty', sql.Decimal(18, 4), newTargetQty],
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
      message: 'Post-FA update thành công',
      data: {
        InventoryLotID: numericLotId,
        LotCode: lot.LotCode,
        Result: result,
        Quantity: qtyNum,
        StockQty: newStockQty,
        InAnalysisQty: newInAnalysisQty,
        ScrappedQty: newScrappedQty,
        ReferenceNo: refNo,
      },
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // bỏ qua nếu transaction chưa mở hoặc đã rollback
    }
    console.error('Create Post-FA update error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { createPostFaUpdate };