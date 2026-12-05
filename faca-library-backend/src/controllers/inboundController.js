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
 * POST /api/warehouse/inbound
 * Tạo phiếu nhập kho / hoàn trả mẫu từ Lab, cập nhật/tạo lô InventoryLots,
 * lưu InboundOrderLines và ghi InventoryTransactions
 */
async function createInboundOrder(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const {
      PO_No,
      SupplierName,
      OrderKind = 'RETURN_FROM_LAB',
      RequesterName = null,
      ReceiverName = null,
      ExpectedDate,
      ReturnDate = null,
      Lines,
      ReceivedBy = null,
      Remark = null,
    } = req.body;

    // Lấy người thực hiện TỪ JWT (đã xác thực qua authMiddleware)
    const actorId = req.user?.userId || null;
    const effectiveDate = ReturnDate || ExpectedDate || new Date().toISOString().slice(0, 10);

    if (!Array.isArray(Lines) || Lines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu danh sách vật liệu/mẫu nhập trả (Lines)',
      });
    }

    const effectiveRequester = (RequesterName || SupplierName || '').trim() || 'Lab Engineer';
    const prefix = OrderKind === 'NEW_INBOUND' ? 'LAB-IN' : 'LAB-RET';
    const effectivePoNo =
      (PO_No || '').trim() ||
      `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`;
    const effectiveSupplier = (SupplierName || effectiveRequester).trim();
    const effectiveRemark =
      (Remark || '').trim() || `Kỹ sư bàn giao/yêu cầu: ${effectiveRequester}`;

    await transaction.begin();

    const inboundOrderCols = await getTableColumns(transaction, 'InboundOrders');
    const inboundLineCols = await getTableColumns(transaction, 'InboundOrderLines');
    const txCols = await getTableColumns(transaction, 'InventoryTransactions');

    // Lấy ProjectID dự phòng đầu tiên nếu dòng nhập không chọn BuildID
    const fallbackProjectResult = await new sql.Request(transaction).query(`
      SELECT TOP 1 ProjectID FROM dbo.Projects ORDER BY ProjectID ASC;
    `);
    const fallbackProjectID = fallbackProjectResult.recordset?.[0]?.ProjectID || null;

    // 1. Tạo phiếu nhập kho / hoàn trả (InboundOrders)
    const orderReq = new sql.Request(transaction)
      .input('PO_No', sql.NVarChar(60), effectivePoNo)
      .input('SupplierName', sql.NVarChar(200), effectiveSupplier)
      .input('ExpectedDate', sql.Date, effectiveDate)
      .input('ReceivedBy', sql.Int, actorId || ReceivedBy)
      .input('Remark', sql.NVarChar(500), effectiveRemark);

    const orderInsertCols = [
      'PO_No',
      'SupplierName',
      'ExpectedDate',
      'TotalQty',
      'Status',
      'ReceivedBy',
      'Remark',
    ];
    const orderInsertVals = [
      '@PO_No',
      '@SupplierName',
      '@ExpectedDate',
      '0',
      "'PENDING'",
      '@ReceivedBy',
      '@Remark',
    ];

    if (inboundOrderCols.has('OrderCode')) {
      orderReq.input('OrderCode', sql.NVarChar(60), effectivePoNo);
      orderInsertCols.push('OrderCode');
      orderInsertVals.push('@OrderCode');
    }
    if (inboundOrderCols.has('OrderKind')) {
      orderReq.input('OrderKind', sql.VarChar(30), OrderKind);
      orderInsertCols.push('OrderKind');
      orderInsertVals.push('@OrderKind');
    }
    if (inboundOrderCols.has('RequesterName')) {
      orderReq.input('RequesterName', sql.NVarChar(150), effectiveRequester);
      orderInsertCols.push('RequesterName');
      orderInsertVals.push('@RequesterName');
    }
    if (inboundOrderCols.has('ReceiverName')) {
      orderReq.input('ReceiverName', sql.NVarChar(150), (ReceiverName || '').trim() || null);
      orderInsertCols.push('ReceiverName');
      orderInsertVals.push('@ReceiverName');
    }
    if (inboundOrderCols.has('ReturnDate')) {
      orderReq.input('ReturnDate', sql.Date, ReturnDate || effectiveDate);
      orderInsertCols.push('ReturnDate');
      orderInsertVals.push('@ReturnDate');
    }

    const createOrderResult = await orderReq.query(`
      INSERT INTO dbo.InboundOrders (${orderInsertCols.join(', ')})
      OUTPUT INSERTED.InboundID
      VALUES (${orderInsertVals.join(', ')});
    `);

    const inboundID = createOrderResult.recordset[0].InboundID;
    let totalInboundQty = 0;

    // 2. Xử lý từng dòng vật tư / mẫu nhập trả
    for (const line of Lines) {
      const {
        MaterialID,
        BuildID = null,
        ProjectID = null,
        Quantity,
        UOM = 'PCS',
        Barcode = null,
        ModelName = null,
        SampleType = null,
        Config = null,
        VcmID = null,
        AnalysisStatus = null,
        ReturnCondition = 'RETURN_OK',
      } = line;

      const qtyNum = Number(Quantity);

      if (!MaterialID || Number.isNaN(qtyNum) || qtyNum <= 0) {
        throw new Error(`Dòng nhập/hoàn trả không hợp lệ: MaterialID=${MaterialID}, Quantity=${Quantity}`);
      }

      const isScrapped = String(ReturnCondition || '').toUpperCase() === 'SCRAPPED';

      // Lấy thông tin vật tư, Build và ProjectID gắn với Build
      const infoResult = await new sql.Request(transaction)
        .input('MaterialID', sql.Int, MaterialID)
        .input('BuildID', sql.Int, BuildID)
        .query(`
          SELECT
            m.MaterialName,
            b.BuildCode,
            b.ProjectID AS BuildProjectID
          FROM dbo.Materials m
          LEFT JOIN dbo.Builds b ON b.BuildID = @BuildID
          WHERE m.MaterialID = @MaterialID;
        `);

      if (!infoResult.recordset || infoResult.recordset.length === 0) {
        throw new Error(`Không tìm thấy vật tư MaterialID=${MaterialID}`);
      }

      const materialName = infoResult.recordset[0].MaterialName || '';
      const buildCode = infoResult.recordset[0].BuildCode || null;
      const resolvedProjectID =
        ProjectID || infoResult.recordset[0].BuildProjectID || fallbackProjectID;

      if (!resolvedProjectID) {
        throw new Error(
          'Không xác định được ProjectID cho lô nhập kho. Vui lòng chọn BuildID hoặc tạo Project trước.'
        );
      }

      // Tìm lô tồn kho hiện có theo MaterialID + BuildID (nếu có)
      const existingLotResult = await new sql.Request(transaction)
        .input('MaterialID', sql.Int, MaterialID)
        .input('BuildID', sql.Int, BuildID)
        .query(`
          SELECT TOP 1
            LotRecordId AS InventoryLotID,
            Lot_ID AS LotCode,
            StockQty,
            ReceivedDate AS ReceiveDate
          FROM dbo.InventoryLots
          WHERE MaterialID = @MaterialID
            AND (@BuildID IS NULL OR BuildID = @BuildID)
          ORDER BY ReceivedDate ASC, LotRecordId ASC;
        `);

      let inventoryLotID;
      let targetLotCode;
      let prevQty = 0;
      let newQty = 0;

      if (existingLotResult.recordset && existingLotResult.recordset.length > 0) {
        const existing = existingLotResult.recordset[0];
        inventoryLotID = existing.InventoryLotID;
        targetLotCode = existing.LotCode;
        prevQty = Number(existing.StockQty || 0);
        newQty = isScrapped ? prevQty : prevQty + qtyNum;

        if (!isScrapped) {
          await new sql.Request(transaction)
            .input('InventoryLotID', sql.Int, inventoryLotID)
            .input('NewStockQty', sql.Decimal(18, 4), newQty)
            .query(`
              UPDATE dbo.InventoryLots
              SET StockQty = @NewStockQty
              WHERE LotRecordId = @InventoryLotID;
            `);
        }
      } else {
        targetLotCode = `LOT-${MaterialID}-${BuildID || '0'}-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 8)}`;
        prevQty = 0;
        newQty = isScrapped ? 0 : qtyNum;

        // Dùng SCOPE_IDENTITY() thay vì OUTPUT INSERTED vì bảng dbo.InventoryLots có trigger
        const insertLotResult = await new sql.Request(transaction)
          .input('LotCode', sql.NVarChar(50), targetLotCode)
          .input('ProjectID', sql.Int, resolvedProjectID)
          .input('MaterialID', sql.Int, MaterialID)
          .input('BuildID', sql.Int, BuildID)
          .input('ReceiveDate', sql.Date, effectiveDate)
          .input('StockQty', sql.Decimal(18, 4), newQty)
          .query(`
            INSERT INTO dbo.InventoryLots (Lot_ID, ProjectId, MaterialID, BuildId, ReceivedDate, StockQty)
            VALUES (@LotCode, @ProjectID, @MaterialID, @BuildID, @ReceiveDate, @StockQty);
            SELECT CAST(SCOPE_IDENTITY() AS INT) AS LotRecordId;
          `);

        inventoryLotID = insertLotResult.recordset[0].InventoryLotID;
      }

      const lotKey = `${MaterialID}-${BuildID || 0}-${targetLotCode}`;
      const effectiveQtyApplied = isScrapped ? 0 : qtyNum;

      // Lưu chi tiết dòng phiếu nhập/hoàn trả (InboundOrderLines)
      const lineReq = new sql.Request(transaction)
        .input('InboundID', sql.Int, inboundID)
        .input('LotCode', sql.NVarChar(50), targetLotCode)
        .input('LotKey', sql.NVarChar(100), lotKey)
        .input('MaterialID', sql.Int, MaterialID)
        .input('MaterialName', sql.NVarChar(200), materialName)
        .input('BuildID', sql.Int, BuildID)
        .input('BuildCode', sql.NVarChar(50), buildCode)
        .input('Quantity', sql.Decimal(18, 4), qtyNum)
        .input('UOM', sql.NVarChar(20), UOM)
        .input('LotQtyReceived', sql.Decimal(18, 4), effectiveQtyApplied);

      const lineInsertCols = [
        'InboundID',
        'LotCode',
        'LotKey',
        'MaterialID',
        'MaterialName',
        'BuildID',
        'BuildCode',
        'Quantity',
        'UOM',
        'LotQtyReceived',
      ];
      const lineInsertVals = [
        '@InboundID',
        '@LotCode',
        '@LotKey',
        '@MaterialID',
        '@MaterialName',
        '@BuildID',
        '@BuildCode',
        '@Quantity',
        '@UOM',
        '@LotQtyReceived',
      ];

      const optionalLineFields = [
        ['SampleType', sql.NVarChar(100), SampleType],
        ['ModelName', sql.NVarChar(150), ModelName],
        ['Barcode', sql.NVarChar(100), Barcode],
        ['VcmID', sql.NVarChar(100), VcmID],
        ['Config', sql.NVarChar(150), Config],
        ['AnalysisStatus', sql.NVarChar(50), AnalysisStatus],
        ['ReturnCondition', sql.VarChar(30), ReturnCondition],
      ];

      for (const [colName, sqlType, val] of optionalLineFields) {
        if (inboundLineCols.has(colName)) {
          lineReq.input(colName, sqlType, val || null);
          lineInsertCols.push(colName);
          lineInsertVals.push(`@${colName}`);
        }
      }

      await lineReq.query(`
        INSERT INTO dbo.InboundOrderLines (${lineInsertCols.join(', ')})
        VALUES (${lineInsertVals.join(', ')});
      `);

      // Ghi log giao dịch kho (InventoryTransactions)
      const labMetaParts = [
        effectiveRequester ? `Requester: ${effectiveRequester}` : '',
        ReceiverName ? `Receiver: ${ReceiverName}` : '',
        ModelName ? `Model: ${ModelName}` : '',
        SampleType ? `Type: ${SampleType}` : '',
        Barcode ? `Barcode: ${Barcode}` : '',
        Config ? `Config: ${Config}` : '',
        AnalysisStatus ? `Status: ${AnalysisStatus}` : '',
        ReturnCondition ? `Condition: ${ReturnCondition}` : '',
      ].filter(Boolean);
      const labMetaText = labMetaParts.length > 0 ? ` [${labMetaParts.join(' | ')}]` : '';

      const txReq = new sql.Request(transaction)
        .input('InventoryLotID', sql.Int, inventoryLotID)
        .input('TransactionType', sql.VarChar(20), isScrapped ? 'SCRAP_LAB' : 'INBOUND')
        .input('Quantity', sql.Decimal(18, 4), effectiveQtyApplied)
        .input('EmployeeID', sql.Int, actorId)
        .input('Note', sql.NVarChar(500), `${effectiveRemark}${labMetaText}`)
        .input('ReferenceNo', sql.NVarChar(60), effectivePoNo)
        .input('LotKey', sql.NVarChar(100), lotKey)
        .input('LotCode', sql.NVarChar(50), targetLotCode)
        .input('MaterialID', sql.Int, MaterialID)
        .input('BuildID', sql.Int, BuildID)
        .input('PreviousQty', sql.Decimal(18, 4), prevQty)
        .input('NewQty', sql.Decimal(18, 4), newQty)
        .input('ReferenceLotKey', sql.NVarChar(100), lotKey)
        .input('ReferenceLotCode', sql.NVarChar(50), targetLotCode)
        .input('CreatedBy', sql.Int, actorId);

      const txInsertCols = [
        'InventoryLotID',
        'TransactionType',
        'TransactionDate',
        'Quantity',
        'EmployeeID',
        'Note',
        'ReferenceNo',
        'LotKey',
        'LotCode',
        'MaterialID',
        'BuildID',
        'PreviousQty',
        'NewQty',
        'ReferenceLotKey',
        'ReferenceLotCode',
        'CreatedBy',
      ];
      const txInsertVals = [
        '@InventoryLotID',
        '@TransactionType',
        'GETDATE()',
        '@Quantity',
        '@EmployeeID',
        '@Note',
        '@ReferenceNo',
        '@LotKey',
        '@LotCode',
        '@MaterialID',
        '@BuildID',
        '@PreviousQty',
        '@NewQty',
        '@ReferenceLotKey',
        '@ReferenceLotCode',
        '@CreatedBy',
      ];

      const optionalTxFields = [
        ['RequesterName', sql.NVarChar(150), effectiveRequester],
        ['ReceiverName', sql.NVarChar(150), ReceiverName || null],
        ['SampleType', sql.NVarChar(100), SampleType || null],
        ['ModelName', sql.NVarChar(150), ModelName || null],
        ['Barcode', sql.NVarChar(100), Barcode || null],
        ['VcmID', sql.NVarChar(100), VcmID || null],
        ['Config', sql.NVarChar(150), Config || null],
        ['AnalysisStatus', sql.NVarChar(50), AnalysisStatus || null],
        ['ReturnCondition', sql.VarChar(30), ReturnCondition || null],
        ['MaterialName', sql.NVarChar(200), materialName || null],
        ['BuildCode', sql.NVarChar(50), buildCode || null],
      ];

      for (const [colName, sqlType, val] of optionalTxFields) {
        if (txCols.has(colName)) {
          txReq.input(colName, sqlType, val);
          txInsertCols.push(colName);
          txInsertVals.push(`@${colName}`);
        }
      }

      await txReq.query(`
        INSERT INTO dbo.InventoryTransactions (${txInsertCols.join(', ')})
        VALUES (${txInsertVals.join(', ')});
      `);

      totalInboundQty += effectiveQtyApplied;
    }

    // 3. Cập nhật tổng số lượng & trạng thái phiếu nhập/hoàn trả
    await new sql.Request(transaction)
      .input('InboundID', sql.Int, inboundID)
      .input('TotalQty', sql.Decimal(18, 4), totalInboundQty)
      .input('Status', sql.VarChar(20), 'RECEIVED')
      .input('ReceivedBy', sql.Int, actorId || ReceivedBy)
      .query(`
        UPDATE dbo.InboundOrders
        SET TotalQty = @TotalQty,
            Status = @Status,
            ReceivedBy = ISNULL(@ReceivedBy, ReceivedBy),
            ReceiptDate = SYSUTCDATETIME(),
            UpdatedAt = SYSUTCDATETIME()
        WHERE InboundID = @InboundID;
      `);

    await transaction.commit();

    return res.status(201).json({
      success: true,
      data: {
        InboundID: inboundID,
        PO_No: effectivePoNo,
        RequesterName: effectiveRequester,
        TotalQty: totalInboundQty,
        Status: 'RECEIVED',
        LinesProcessed: Lines.length,
      },
      message: 'Tạo phiếu nhập kho / hoàn trả mẫu thành công',
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // bỏ qua nếu transaction chưa kịp mở
    }

    console.error('Create inbound order error:', err);
    return res.status(400).json({
      success: false,
      message: err.message || 'Lỗi hệ thống khi tạo phiếu nhập kho',
    });
  }
}

module.exports = {
  createInboundOrder,
};