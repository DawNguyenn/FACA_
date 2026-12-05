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
 * POST /api/warehouse/stocktake
 * Tạo phiếu kiểm kê, ghi nhận chênh lệch, cập nhật tồn lô nếu lệch & lưu log InventoryTransactions
 */
async function createStocktake(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const {
      PeriodName,
      StocktakeDate,
      CheckerName = null,
      Remark = null,
      Lines,
    } = req.body;

    // Lấy người thực hiện TỪ JWT (đã xác thực qua authMiddleware)
    const performerId = req.user?.userId;
    if (!performerId) {
      return res.status(401).json({
        success: false,
        message: 'Chưa xác thực người dùng',
      });
    }

    const cleanPeriodName = (PeriodName || '').trim();
    const stocktakeDateValue = StocktakeDate || new Date().toISOString().slice(0, 10);

    if (!cleanPeriodName || !Array.isArray(Lines) || Lines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu thông tin bắt buộc: PeriodName hoặc Lines',
      });
    }

    await transaction.begin();

    const stocktakeCols = await getTableColumns(transaction, 'Stocktakes');
    const stocktakeLineCols = await getTableColumns(transaction, 'StocktakeLines');
    const txCols = await getTableColumns(transaction, 'InventoryTransactions');

    const finalRemark = [
      CheckerName ? `Người kiểm kê: ${String(CheckerName).trim()}` : '',
      Remark ? String(Remark).trim() : '',
    ]
      .filter(Boolean)
      .join(' | ') || null;

    // 1. Tạo phiếu kiểm kê (Stocktakes)
    const stReq = new sql.Request(transaction)
      .input('PeriodName', sql.NVarChar(100), cleanPeriodName)
      .input('StocktakeDate', sql.Date, stocktakeDateValue)
      .input('PerformedBy', sql.Int, performerId)
      .input('Remark', sql.NVarChar(500), finalRemark);

    const stCols = ['PeriodName', 'StocktakeDate', 'PerformedBy', 'Status', 'Remark'];
    const stVals = ['@PeriodName', '@StocktakeDate', '@PerformedBy', "'OPEN'", '@Remark'];

    if (stocktakeCols.has('CheckerName')) {
      stReq.input('CheckerName', sql.NVarChar(150), (CheckerName || '').trim() || null);
      stCols.push('CheckerName');
      stVals.push('@CheckerName');
    }

    const createResult = await stReq.query(`
      INSERT INTO dbo.Stocktakes (${stCols.join(', ')})
      OUTPUT INSERTED.StocktakeID
      VALUES (${stVals.join(', ')});
    `);

    const stocktakeID = createResult.recordset[0].StocktakeID;
    const refNo = `ST-${stocktakeID}`;

    // 2. Xử lý từng dòng kiểm kê
    for (const line of Lines) {
      const {
        MaterialID,
        BuildID = null,
        ActualQty,
        LotCode = null,
        Barcode = null,
        ModelName = null,
        SampleType = null,
        Note = null,
      } = line;

      const numericMaterialId = Number(MaterialID);
      const actualQtyNum = Number(ActualQty);

      if (
        !numericMaterialId ||
        Number.isNaN(numericMaterialId) ||
        ActualQty === undefined ||
        ActualQty === null ||
        ActualQty === '' ||
        Number.isNaN(actualQtyNum) ||
        actualQtyNum < 0
      ) {
        throw new Error(
          `Dòng kiểm kê không hợp lệ: MaterialID=${MaterialID}, ActualQty=${ActualQty}`
        );
      }

      const cleanLotCode = (LotCode || '').trim() || null;

      // Lấy thông tin vật tư + lô tồn kho hiện tại (nếu có)
      const lotQuery = await new sql.Request(transaction)
        .input('MaterialID', sql.Int, numericMaterialId)
        .input('BuildID', sql.Int, BuildID ? Number(BuildID) : null)
        .input('LotCode', sql.NVarChar(50), cleanLotCode)
        .query(`
          SELECT TOP 1
            m.MaterialName,
            b.BuildCode,
            il.LotRecordId AS InventoryLotID,
            il.Lot_ID AS LotCode,
            il.StockQty
          FROM dbo.Materials m
          LEFT JOIN dbo.Builds b ON b.BuildID = @BuildID
          LEFT JOIN dbo.InventoryLots il
            ON il.MaterialID = m.MaterialID
           AND (@BuildID IS NULL OR il.BuildID = @BuildID)
           AND (@LotCode IS NULL OR il.Lot_ID = @LotCode)
          WHERE m.MaterialID = @MaterialID
          ORDER BY il.LotRecordId ASC;
        `);

      if (!lotQuery.recordset || lotQuery.recordset.length === 0) {
        throw new Error(`Không tìm thấy vật tư MaterialID=${numericMaterialId}`);
      }

      const row = lotQuery.recordset[0];
      const expectedQtyNum =
        row.StockQty !== null && row.StockQty !== undefined ? Number(row.StockQty) : 0;
      const varianceQtyNum = actualQtyNum - expectedQtyNum;
      const finalLotCode = row.LotCode || cleanLotCode || `NO-LOT-${numericMaterialId}`;
      const resolvedBuildId = BuildID ? Number(BuildID) : null;
      const finalLotKey = `${numericMaterialId}-${resolvedBuildId || 0}-${finalLotCode}`;

      const lineNoteParts = [
        Barcode ? `Barcode: ${String(Barcode).trim()}` : '',
        ModelName ? `Model: ${String(ModelName).trim()}` : '',
        SampleType ? `Type: ${String(SampleType).trim()}` : '',
        Note ? String(Note).trim() : '',
      ].filter(Boolean);
      const mergedLineNote = lineNoteParts.join(' | ') || null;

      // Insert StocktakeLines (VarianceQty tự tính do là PERSISTED computed column)
      const lineReq = new sql.Request(transaction)
        .input('StocktakeID', sql.Int, stocktakeID)
        .input('LotKey', sql.NVarChar(100), finalLotKey)
        .input('LotCode', sql.NVarChar(50), finalLotCode)
        .input('MaterialID', sql.Int, numericMaterialId)
        .input('MaterialName', sql.NVarChar(200), row.MaterialName || '')
        .input('BuildID', sql.Int, resolvedBuildId)
        .input('BuildCode', sql.NVarChar(50), row.BuildCode || null)
        .input('ExpectedQty', sql.Decimal(18, 4), expectedQtyNum)
        .input('ActualQty', sql.Decimal(18, 4), actualQtyNum)
        .input('Note', sql.NVarChar(500), mergedLineNote);

      const lineCols = [
        'StocktakeID',
        'LotKey',
        'LotCode',
        'MaterialID',
        'MaterialName',
        'BuildID',
        'BuildCode',
        'ExpectedQty',
        'ActualQty',
        'Note',
      ];
      const lineVals = [
        '@StocktakeID',
        '@LotKey',
        '@LotCode',
        '@MaterialID',
        '@MaterialName',
        '@BuildID',
        '@BuildCode',
        '@ExpectedQty',
        '@ActualQty',
        '@Note',
      ];

      if (stocktakeLineCols.has('Barcode')) {
        lineReq.input('Barcode', sql.NVarChar(100), (Barcode || '').trim() || null);
        lineCols.push('Barcode');
        lineVals.push('@Barcode');
      }
      if (stocktakeLineCols.has('ModelName')) {
        lineReq.input('ModelName', sql.NVarChar(150), (ModelName || '').trim() || null);
        lineCols.push('ModelName');
        lineVals.push('@ModelName');
      }
      if (stocktakeLineCols.has('SampleType')) {
        lineReq.input('SampleType', sql.NVarChar(100), (SampleType || '').trim() || null);
        lineCols.push('SampleType');
        lineVals.push('@SampleType');
      }

      await lineReq.query(`
        INSERT INTO dbo.StocktakeLines (${lineCols.join(', ')})
        VALUES (${lineVals.join(', ')});
      `);

      // Nếu có chênh lệch & có lô tương ứng -> cập nhật tồn kho + ghi log InventoryTransactions
      if (varianceQtyNum !== 0 && row.InventoryLotID) {
        await new sql.Request(transaction)
          .input('InventoryLotID', sql.Int, row.InventoryLotID)
          .input('ActualQty', sql.Decimal(18, 4), actualQtyNum)
          .query(`
            UPDATE dbo.InventoryLots
            SET StockQty = @ActualQty
            WHERE LotRecordId = @InventoryLotID;
          `);

        const txNote =
          mergedLineNote || `Kiểm kê ${cleanPeriodName} (lệch ${varianceQtyNum})`;

        const txReq = new sql.Request(transaction)
          .input('InventoryLotID', sql.Int, row.InventoryLotID)
          .input('TransactionType', sql.VarChar(20), 'STOCKTAKE')
          .input('Quantity', sql.Decimal(18, 4), varianceQtyNum)
          .input('Note', sql.NVarChar(500), txNote)
          .input('CreatedBy', sql.Int, performerId);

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

        const optionalTxFields = [
          ['ReferenceNo', sql.NVarChar(60), refNo],
          ['LotKey', sql.NVarChar(100), finalLotKey],
          ['LotCode', sql.NVarChar(50), finalLotCode],
          ['MaterialID', sql.Int, numericMaterialId],
          ['MaterialName', sql.NVarChar(200), row.MaterialName || null],
          ['BuildID', sql.Int, resolvedBuildId],
          ['BuildCode', sql.NVarChar(50), row.BuildCode || null],
          ['PreviousQty', sql.Decimal(18, 4), expectedQtyNum],
          ['NewQty', sql.Decimal(18, 4), actualQtyNum],
          ['EmployeeID', sql.Int, performerId],
          ['RequesterName', sql.NVarChar(150), (CheckerName || '').trim() || null],
          ['Barcode', sql.NVarChar(100), (Barcode || '').trim() || null],
          ['ModelName', sql.NVarChar(150), (ModelName || '').trim() || null],
          ['SampleType', sql.NVarChar(100), (SampleType || '').trim() || null],
        ];

        for (const [colName, sqlType, val] of optionalTxFields) {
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
      }
    }

    // 3. Cập nhật phiếu kiểm kê sang COMPLETED
    await new sql.Request(transaction)
      .input('StocktakeID', sql.Int, stocktakeID)
      .query(`
        UPDATE dbo.Stocktakes
        SET Status = 'COMPLETED',
            PerformedAt = SYSUTCDATETIME()
        WHERE StocktakeID = @StocktakeID;
      `);

    await transaction.commit();

    return res.status(201).json({
      success: true,
      data: {
        StocktakeID: stocktakeID,
        PeriodName: cleanPeriodName,
        StocktakeDate: stocktakeDateValue,
        Status: 'COMPLETED',
        LinesProcessed: Lines.length,
      },
      message: 'Tạo phiếu kiểm kê thành công',
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // bỏ qua nếu transaction chưa kịp bắt đầu
    }

    console.error('Create stocktake error:', err);
    return res.status(500).json({
      success: false,
      message: err.message || 'Lỗi hệ thống khi tạo phiếu kiểm kê',
    });
  }
}

module.exports = {
  createStocktake,
};