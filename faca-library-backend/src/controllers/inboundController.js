const { sql, poolPromise } = require('../config/db');
const { syncItemsToLab } = require('../services/labSyncService');
const { insertLabInventoryTransactions } = require('./pickingRequestController');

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

async function resolveActorEmployeeId(transaction, actorId) {
  const parsedActor = Number(actorId);
  if (Number.isInteger(parsedActor) && parsedActor > 0) {
    return parsedActor;
  }

  try {
    const userCols = await getTableColumns(transaction, 'users');
    if (userCols.has('user_id')) {
      const activeFilter = userCols.has('is_active') ? 'WHERE is_active = 1' : '';
      const res = await new sql.Request(transaction).query(`
        SELECT TOP 1 user_id AS id
        FROM dbo.users
        ${activeFilter}
        ORDER BY user_id ASC;
      `);
      const found = Number(res.recordset?.[0]?.id);
      if (Number.isInteger(found) && found > 0) {
        return found;
      }
    }
  } catch (_) {}

  return 1;
}

function resolveLabTxType(orderKind) {
  const upper = String(orderKind || '').trim().toUpperCase();
  if (upper === 'LAB_RETURN' || upper === 'RETURN' || upper === 'RETURN_FROM_LAB') {
    return 'LAB_RETURN';
  }
  if (upper === 'LAB_INBOUND' || upper === 'INBOUND' || upper === 'NEW_INBOUND') {
    return 'LAB_INBOUND';
  }
  return upper || 'LAB_INBOUND';
}

/**
 * POST /api/warehouse/inbound
 * Tạo phiếu nhập kho / hoàn trả mẫu từ Lab, cập nhật/tạo lô InventoryLots,
 * lưu InboundOrderLines, ghi InventoryTransactions và đồng bộ Lab-View.
 */
async function createInboundOrder(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const body = req.body || {};
    const {
      PO_No,
      SupplierName,
      OrderKind = 'RETURN_FROM_LAB',
      DRI_FA = null,
      RequesterName = null,
      Receiver = null,
      ReceiverName = null,
      ExpectedDate,
      Received_Date = null,
      ReturnDate = null,
      Return_Date = null,
      ReceivedBy = null,
      Remark = null,
      Note = null,
    } = body;

    const rawLines = Array.isArray(body.Lines)
      ? body.Lines
      : Array.isArray(body.Items)
      ? body.Items
      : [];

    if (!Array.isArray(rawLines) || rawLines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu danh sách vật liệu/mẫu nhập trả (Lines)',
      });
    }

    const actorId =
      req.user?.userId ||
      req.user?.user_id ||
      req.user?.id ||
      req.user?.employeeId ||
      null;

    const upperOrderKind = String(OrderKind || 'RETURN_FROM_LAB').trim().toUpperCase();
    const isLabFlow =
      upperOrderKind !== 'WAREHOUSE_INBOUND' &&
      upperOrderKind !== 'PO_INBOUND' &&
      body.updateInventoryLots !== true;

    const labTxType = resolveLabTxType(upperOrderKind);
    const effectiveReturnDate = ReturnDate || Return_Date || null;
    const effectiveDate =
      effectiveReturnDate ||
      Received_Date ||
      ExpectedDate ||
      new Date().toISOString().slice(0, 10);

    const effectiveRequester =
      String(RequesterName || DRI_FA || SupplierName || '').trim() || 'Lab Engineer';
    const effectiveReceiver =
      String(ReceiverName || Receiver || '').trim() || null;

    const prefix = labTxType === 'LAB_RETURN' ? 'LAB-RET' : 'LAB-IN';
    const effectivePoNo =
      String(PO_No || '').trim() ||
      `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`;
    const effectiveSupplier = String(SupplierName || effectiveRequester).trim();
    const effectiveRemark =
      String(Remark || Note || '').trim() || `Kỹ sư bàn giao/yêu cầu: ${effectiveRequester}`;

    await transaction.begin();
    const resolvedEmployeeId = await resolveActorEmployeeId(transaction, actorId);

    const inboundOrderCols = await getTableColumns(transaction, 'InboundOrders');
    const inboundLineCols = await getTableColumns(transaction, 'InboundOrderLines');
    const txCols = await getTableColumns(transaction, 'InventoryTransactions');

    const fallbackProjectResult = await new sql.Request(transaction).query(`
      SELECT TOP 1 ProjectID FROM dbo.Projects ORDER BY ProjectID ASC;
    `);
    const fallbackProjectID = fallbackProjectResult.recordset?.[0]?.ProjectID || null;

    // 1. Tạo phiếu nhập kho / hoàn trả (InboundOrders)
    const orderReq = new sql.Request(transaction)
      .input('PO_No', sql.NVarChar(60), effectivePoNo)
      .input('SupplierName', sql.NVarChar(200), effectiveSupplier)
      .input('ExpectedDate', sql.Date, effectiveDate)
      .input('ReceivedBy', sql.Int, resolvedEmployeeId || ReceivedBy)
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
      orderReq.input('OrderKind', sql.VarChar(30), upperOrderKind);
      orderInsertCols.push('OrderKind');
      orderInsertVals.push('@OrderKind');
    }
    if (inboundOrderCols.has('RequesterName')) {
      orderReq.input('RequesterName', sql.NVarChar(150), effectiveRequester);
      orderInsertCols.push('RequesterName');
      orderInsertVals.push('@RequesterName');
    }
    if (inboundOrderCols.has('ReceiverName')) {
      orderReq.input('ReceiverName', sql.NVarChar(150), effectiveReceiver);
      orderInsertCols.push('ReceiverName');
      orderInsertVals.push('@ReceiverName');
    }
    if (inboundOrderCols.has('ReturnDate')) {
      orderReq.input('ReturnDate', sql.Date, effectiveReturnDate || effectiveDate);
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
    const labItems = [];
    const labTxEntries = [];

    // 2. Xử lý từng dòng vật tư / mẫu nhập trả
    for (let idx = 0; idx < rawLines.length; idx += 1) {
      const line = rawLines[idx] || {};
      const {
        MaterialID = null,
        BuildID = null,
        ProjectID = null,
        Quantity = 1,
        ConfirmedQty = null,
        UOM = 'PCS',
        Barcode = null,
        ModelName = null,
        Model = null,
        SampleType = null,
        Sample_Type = null,
        Config = null,
        VcmID = null,
        VCM_ID = null,
        AnalysisStatus = null,
        Analysis_Status = null,
        ReturnCondition = 'RETURN_OK',
      } = line;

      const qtyNum = Number(Quantity);
      const effectiveBarcode = String(Barcode || line.barcode || '').trim() || null;
      const effectiveVcmId = String(VCM_ID || VcmID || line.vcmId || '').trim() || null;
      const effectiveModelName =
        String(ModelName || Model || line.modelName || '').trim() || null;
      const effectiveSampleType =
        String(SampleType || Sample_Type || line.sampleType || '').trim() || null;
      const effectiveConfig = String(Config || line.config || '').trim() || null;
      const effectiveAnalysisStatus =
        String(Analysis_Status || AnalysisStatus || line.analysisStatus || '').trim() || null;

      if (Number.isNaN(qtyNum) || qtyNum <= 0) {
        throw new Error(
          `Dòng nhập/hoàn trả thứ ${idx + 1} không hợp lệ: Quantity=${Quantity}`
        );
      }

      if (!MaterialID && !isLabFlow) {
        throw new Error(
          `Dòng nhập/hoàn trả không hợp lệ: MaterialID=${MaterialID}, Quantity=${Quantity}`
        );
      }

      if (!MaterialID && isLabFlow && !effectiveBarcode && !effectiveVcmId && !effectiveModelName) {
        throw new Error(
          `Dòng mẫu Lab thứ ${idx + 1} thiếu Barcode, VCM_ID và Model`
        );
      }

      const isScrapped = String(ReturnCondition || '').toUpperCase() === 'SCRAPPED';
      const parsedMatId =
        MaterialID !== null && MaterialID !== undefined && String(MaterialID).trim() !== ''
          ? Number(MaterialID)
          : null;
      const parsedBuildId =
        BuildID !== null && BuildID !== undefined && String(BuildID).trim() !== ''
          ? Number(BuildID)
          : null;

      let materialName = effectiveModelName || '';
      let buildCode = null;
      let resolvedProjectID = ProjectID || fallbackProjectID;

      if (parsedMatId) {
        const infoResult = await new sql.Request(transaction)
          .input('MaterialID', sql.Int, parsedMatId)
          .input('BuildID', sql.Int, parsedBuildId)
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
          throw new Error(`Không tìm thấy vật tư MaterialID=${parsedMatId}`);
        }

        materialName = infoResult.recordset[0].MaterialName || effectiveModelName || '';
        buildCode = infoResult.recordset[0].BuildCode || null;
        resolvedProjectID =
          ProjectID || infoResult.recordset[0].BuildProjectID || fallbackProjectID;
      }

      let inventoryLotID = null;
      let targetLotCode =
        effectiveBarcode ||
        effectiveVcmId ||
        `LAB-${parsedMatId || 'SMP'}-${parsedBuildId || '0'}-${Date.now().toString(36)}`;
      let prevQty = 0;
      let newQty = 0;

      if (!isLabFlow) {
        if (!resolvedProjectID) {
          throw new Error(
            'Không xác định được ProjectID cho lô nhập kho. Vui lòng chọn BuildID hoặc tạo Project trước.'
          );
        }

        const existingLotResult = await new sql.Request(transaction)
          .input('MaterialID', sql.Int, parsedMatId)
          .input('BuildID', sql.Int, parsedBuildId)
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
          targetLotCode = `LOT-${parsedMatId || '0'}-${parsedBuildId || '0'}-${Date.now().toString(
            36
          )}-${Math.random().toString(36).slice(2, 8)}`;
          prevQty = 0;
          newQty = isScrapped ? 0 : qtyNum;

          const insertLotResult = await new sql.Request(transaction)
            .input('LotCode', sql.NVarChar(50), targetLotCode)
            .input('ProjectID', sql.Int, resolvedProjectID)
            .input('MaterialID', sql.Int, parsedMatId)
            .input('BuildID', sql.Int, parsedBuildId)
            .input('ReceiveDate', sql.Date, effectiveDate)
            .input('StockQty', sql.Decimal(18, 4), newQty)
            .query(`
              INSERT INTO dbo.InventoryLots (Lot_ID, ProjectId, MaterialID, BuildId, ReceivedDate, StockQty)
              VALUES (@LotCode, @ProjectID, @MaterialID, @BuildID, @ReceiveDate, @StockQty);
              SELECT CAST(SCOPE_IDENTITY() AS INT) AS LotRecordId;
            `);

          inventoryLotID = insertLotResult.recordset[0].LotRecordId;
        }
      }

      const lotKey = `${parsedMatId || 0}-${parsedBuildId || 0}-${targetLotCode}`;
      const effectiveQtyApplied = isScrapped ? 0 : qtyNum;

      // Chỉ lưu InboundOrderLines khi có MaterialID hoặc là luồng nhập kho thường (!isLabFlow)
      if (parsedMatId || !isLabFlow) {
        const lineReq = new sql.Request(transaction)
          .input('InboundID', sql.Int, inboundID)
          .input('LotCode', sql.NVarChar(50), String(targetLotCode).slice(0, 50))
          .input('LotKey', sql.NVarChar(100), String(lotKey).slice(0, 100))
          .input('MaterialID', sql.Int, parsedMatId)
          .input('MaterialName', sql.NVarChar(200), materialName || effectiveBarcode || 'Mẫu Lab')
          .input('BuildID', sql.Int, parsedBuildId)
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
          ['SampleType', sql.NVarChar(100), effectiveSampleType],
          ['ModelName', sql.NVarChar(150), effectiveModelName],
          ['Barcode', sql.NVarChar(100), effectiveBarcode],
          ['VcmID', sql.NVarChar(100), effectiveVcmId],
          ['VCM_ID', sql.NVarChar(100), effectiveVcmId],
          ['Config', sql.NVarChar(150), effectiveConfig],
          ['AnalysisStatus', sql.NVarChar(50), effectiveAnalysisStatus],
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
      }

      if (!isLabFlow && inventoryLotID) {
        const labMetaParts = [
          effectiveRequester ? `Requester: ${effectiveRequester}` : '',
          effectiveReceiver ? `Receiver: ${effectiveReceiver}` : '',
          effectiveModelName ? `Model: ${effectiveModelName}` : '',
          effectiveSampleType ? `Type: ${effectiveSampleType}` : '',
          effectiveBarcode ? `Barcode: ${effectiveBarcode}` : '',
          effectiveConfig ? `Config: ${effectiveConfig}` : '',
          effectiveAnalysisStatus ? `Status: ${effectiveAnalysisStatus}` : '',
          ReturnCondition ? `Condition: ${ReturnCondition}` : '',
        ].filter(Boolean);
        const labMetaText = labMetaParts.length > 0 ? ` [${labMetaParts.join(' | ')}]` : '';

        const txReq = new sql.Request(transaction)
          .input('InventoryLotID', sql.Int, inventoryLotID)
          .input('TransactionType', sql.VarChar(20), isScrapped ? 'SCRAP_LAB' : 'INBOUND')
          .input('Quantity', sql.Decimal(18, 4), effectiveQtyApplied)
          .input('EmployeeID', sql.Int, resolvedEmployeeId)
          .input('Note', sql.NVarChar(500), `${effectiveRemark}${labMetaText}`)
          .input('ReferenceNo', sql.NVarChar(60), effectivePoNo)
          .input('LotKey', sql.NVarChar(100), String(lotKey).slice(0, 100))
          .input('LotCode', sql.NVarChar(50), String(targetLotCode).slice(0, 50))
          .input('MaterialID', sql.Int, parsedMatId)
          .input('BuildID', sql.Int, parsedBuildId)
          .input('PreviousQty', sql.Decimal(18, 4), prevQty)
          .input('NewQty', sql.Decimal(18, 4), newQty)
          .input('ReferenceLotKey', sql.NVarChar(100), String(lotKey).slice(0, 100))
          .input('ReferenceLotCode', sql.NVarChar(50), String(targetLotCode).slice(0, 50))
          .input('CreatedBy', sql.Int, resolvedEmployeeId);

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
          'SYSUTCDATETIME()',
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
          ['ReceiverName', sql.NVarChar(150), effectiveReceiver],
          ['SampleType', sql.NVarChar(100), effectiveSampleType],
          ['ModelName', sql.NVarChar(150), effectiveModelName],
          ['Barcode', sql.NVarChar(100), effectiveBarcode],
          ['VcmID', sql.NVarChar(100), effectiveVcmId],
          ['VCM_ID', sql.NVarChar(100), effectiveVcmId],
          ['Config', sql.NVarChar(150), effectiveConfig],
          ['AnalysisStatus', sql.NVarChar(50), effectiveAnalysisStatus],
          ['ReturnCondition', sql.VarChar(30), ReturnCondition],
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
      }

      if (isLabFlow) {
        const resolvedQty = Math.max(1, Math.round(qtyNum));
        const resolvedConfirmedQty =
          ConfirmedQty !== undefined &&
          ConfirmedQty !== null &&
          ConfirmedQty !== '' &&
          !Number.isNaN(Number(ConfirmedQty))
            ? Math.max(0, Math.round(Number(ConfirmedQty)))
            : resolvedQty;

        labTxEntries.push({
          TransactionType: labTxType,
          ReferenceNo: effectivePoNo,
          Barcode: effectiveBarcode,
          VCM_ID: effectiveVcmId,
          SampleType: effectiveSampleType,
          ModelName: effectiveModelName || materialName || null,
          Config: effectiveConfig,
          Quantity: resolvedQty,
          ConfirmedQty: resolvedConfirmedQty,
          AnalysisStatus:
            effectiveAnalysisStatus || (isScrapped ? 'SCRAPPED' : 'PENDING'),
          RequesterName: effectiveRequester,
          ReceiverName: effectiveReceiver || effectiveRequester,
          EmployeeID: resolvedEmployeeId,
          CreatedBy: resolvedEmployeeId,
          Note: line.Note || line.note || effectiveRemark,
        });

        labItems.push({
          ...line,
          Sample_Type: effectiveSampleType,
          Model: effectiveModelName || materialName || null,
          Barcode: effectiveBarcode,
          VCM_ID: effectiveVcmId,
          Config: effectiveConfig,
          Receiver: line.Receiver ?? effectiveReceiver ?? effectiveRequester,
          Analysis_Status:
            effectiveAnalysisStatus || (isScrapped ? 'SCRAPPED' : 'PENDING'),
          DRI_FA: line.DRI_FA ?? effectiveRequester,
          Received_Date:
            line.Received_Date ??
            (labTxType === 'LAB_INBOUND' ? effectiveDate : null),
          Return_Date:
            line.Return_Date ??
            effectiveReturnDate ??
            (labTxType === 'LAB_RETURN' ? effectiveDate : null),
          Quantity: resolvedQty,
        });
      }

      totalInboundQty += effectiveQtyApplied;
    }

    let syncedIssueIds = [];
    if (isLabFlow && labItems.length > 0) {
      await insertLabInventoryTransactions(transaction, labTxEntries);

      syncedIssueIds = await syncItemsToLab(
        transaction,
        labItems,
        {
          refNo: effectivePoNo,
          requesterName: effectiveRequester,
          receiverName: effectiveReceiver,
          receivedDate: labTxType === 'LAB_INBOUND' ? effectiveDate : null,
          returnDate:
            effectiveReturnDate || (labTxType === 'LAB_RETURN' ? effectiveDate : null),
          remark: effectiveRemark,
          processStage: labTxType,
        },
        resolvedEmployeeId
      );
    }

    // 3. Cập nhật tổng số lượng & trạng thái phiếu nhập/hoàn trả
    await new sql.Request(transaction)
      .input('InboundID', sql.Int, inboundID)
      .input('TotalQty', sql.Decimal(18, 4), totalInboundQty)
      .input('Status', sql.VarChar(20), 'RECEIVED')
      .input('ReceivedBy', sql.Int, resolvedEmployeeId || ReceivedBy)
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
        LinesProcessed: rawLines.length,
        syncedIssueIds,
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