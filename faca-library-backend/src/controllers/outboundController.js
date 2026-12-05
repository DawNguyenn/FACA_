const { sql, poolPromise } = require('../config/db');

/**
 * POST /api/warehouse/outbound
 * Tạo phiếu xuất kho theo chuẩn FIFO + SQL Transaction + Rollback khi lỗi
 */
async function createOutboundOrder(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const {
      SO_No,
      CustomerName,
      RequesterName = null,
      RequiredDate = null,
      Lines,
      ApprovedBy = null,
      Remark = null,
    } = req.body;

    // Lấy người thực hiện TỪ JWT (đã xác thực qua authMiddleware).
    const actorId = req.user?.userId;

    if (!Array.isArray(Lines) || Lines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu thông tin bắt buộc: Lines',
      });
    }

    const effectiveRequester = (RequesterName || CustomerName || '').trim() || 'Lab Engineer';
    const effectiveSoNo =
      (SO_No || '').trim() ||
      `LAB-OUT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`;
    const effectiveCustomerName = (CustomerName || effectiveRequester).trim();
    const effectiveRemark =
      (Remark || '').trim() || `Kỹ sư yêu cầu: ${effectiveRequester}`;

    await transaction.begin();

    // 1. Tạo phiếu xuất kho
    const createOrderResult = await new sql.Request(transaction)
      .input('SO_No', sql.NVarChar(60), effectiveSoNo)
      .input('CustomerName', sql.NVarChar(200), effectiveCustomerName)
      .input('RequiredDate', sql.Date, RequiredDate)
      .input('ApprovedBy', sql.Int, ApprovedBy)
      .input('Remark', sql.NVarChar(500), effectiveRemark)
      .query(`
        INSERT INTO dbo.OutboundOrders (SO_No, CustomerName, RequiredDate, Status, ApprovedBy, Remark)
        OUTPUT INSERTED.OutboundID
        VALUES (@SO_No, @CustomerName, @RequiredDate, 'PENDING', @ApprovedBy, @Remark);
      `);

    const outboundID = createOrderResult.recordset[0].OutboundID;
    let totalOutboundQty = 0;

    // 2. Xử lý từng dòng vật tư theo FIFO (nhập/nhận trước xuất trước)
    for (const line of Lines) {
      const {
        MaterialID,
        BuildID = null,
        Quantity,
        SampleType = null,
        ModelName = null,
        Barcode = null,
        Config = null,
      } = line;
      const requestedQty = Number(Quantity);

      if (!MaterialID || Number.isNaN(requestedQty) || requestedQty <= 0) {
        throw new Error(`Dòng xuất không hợp lệ: MaterialID=${MaterialID}, Quantity=${Quantity}`);
      }

      const lotsResult = await new sql.Request(transaction)
        .input('MaterialID', sql.Int, MaterialID)
        .input('BuildID', sql.Int, BuildID)
        .query(`
          SELECT
            il.LotRecordId AS InventoryLotID,
            il.Lot_ID AS LotCode,
            il.StockQty,
            il.ReceivedDate AS ReceiveDate,
            m.MaterialName,
            b.BuildCode
          FROM dbo.InventoryLots il
          INNER JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
          LEFT JOIN dbo.Builds b ON b.BuildID = il.BuildID
          WHERE il.MaterialID = @MaterialID
            AND (@BuildID IS NULL OR il.BuildID = @BuildID)
            AND il.StockQty > 0
          ORDER BY il.ReceivedDate ASC, il.LotRecordId ASC;
        `);

      const availableLots = lotsResult.recordset || [];
      const totalAvailable = availableLots.reduce((sum, item) => sum + Number(item.StockQty || 0), 0);

      if (totalAvailable < requestedQty) {
        throw new Error(
          `Không đủ tồn kho FIFO cho MaterialID=${MaterialID}, BuildID=${BuildID}. Cần ${requestedQty}, khả dụng ${totalAvailable}`
        );
      }

      let remainingToDeduct = requestedQty;

      const labMetaParts = [
        effectiveRequester ? `Requester: ${effectiveRequester}` : '',
        ModelName ? `Model: ${ModelName}` : '',
        SampleType ? `Type: ${SampleType}` : '',
        Barcode ? `Barcode: ${Barcode}` : '',
        Config ? `Config: ${Config}` : '',
      ].filter(Boolean);
      const labMetaText = labMetaParts.length > 0 ? ` [${labMetaParts.join(' | ')}]` : '';

      for (const lot of availableLots) {
        if (remainingToDeduct <= 0) break;

        const prevQty = Number(lot.StockQty);
        const qtyToDeduct = Math.min(remainingToDeduct, prevQty);
        const newQty = prevQty - qtyToDeduct;
        const lotKey = `${MaterialID}-${BuildID || 0}-${lot.LotCode}`;

        // Trừ tồn kho lô theo Transaction
        await new sql.Request(transaction)
          .input('InventoryLotID', sql.Int, lot.InventoryLotID)
          .input('NewStockQty', sql.Decimal(18, 4), newQty)
          .query(`
            UPDATE dbo.InventoryLots
            SET StockQty = @NewStockQty
            WHERE LotRecordId = @InventoryLotID;
          `);

        // Lưu chi tiết dòng phiếu xuất (trên từng lô đã trích)
        await new sql.Request(transaction)
          .input('OutboundID', sql.Int, outboundID)
          .input('LotKey', sql.NVarChar(100), lotKey)
          .input('LotCode', sql.NVarChar(50), lot.LotCode)
          .input('MaterialID', sql.Int, MaterialID)
          .input('MaterialName', sql.NVarChar(200), lot.MaterialName || '')
          .input('BuildID', sql.Int, BuildID)
          .input('BuildCode', sql.NVarChar(50), lot.BuildCode || null)
          .input('Quantity', sql.Decimal(18, 4), qtyToDeduct)
          .input('RemainingQty', sql.Decimal(18, 4), newQty)
          .input('UOM', sql.NVarChar(20), 'PCS')
          .query(`
            INSERT INTO dbo.OutboundOrderLines (
              OutboundID, LotKey, LotCode, MaterialID, MaterialName,
              BuildID, BuildCode, Quantity, RemainingQty, UOM
            )
            VALUES (
              @OutboundID, @LotKey, @LotCode, @MaterialID, @MaterialName,
              @BuildID, @BuildCode, @Quantity, @RemainingQty, @UOM
            );
          `);

        // Ghi log giao dịch kho phục vụ truy xuất nguồn gốc
        await new sql.Request(transaction)
          .input('InventoryLotID', sql.Int, lot.InventoryLotID)
          .input('TransactionType', sql.VarChar(20), 'OUTBOUND')
          .input('Quantity', sql.Decimal(18, 4), -qtyToDeduct)
          .input('EmployeeID', sql.Int, actorId)
          .input('Note', sql.NVarChar(500), `FIFO outbound (${effectiveSoNo})${labMetaText}`)
          .input('ReferenceNo', sql.NVarChar(60), effectiveSoNo)
          .input('LotKey', sql.NVarChar(100), lotKey)
          .input('LotCode', sql.NVarChar(50), lot.LotCode)
          .input('MaterialID', sql.Int, MaterialID)
          .input('BuildID', sql.Int, BuildID)
          .input('PreviousQty', sql.Decimal(18, 4), prevQty)
          .input('NewQty', sql.Decimal(18, 4), newQty)
          .input('ReferenceLotKey', sql.NVarChar(100), lotKey)
          .input('ReferenceLotCode', sql.NVarChar(50), lot.LotCode)
          .input('CreatedBy', sql.Int, actorId)
          .query(`
            INSERT INTO dbo.InventoryTransactions (
              InventoryLotID, TransactionType, TransactionDate, Quantity,
              EmployeeID, Note, ReferenceNo, LotKey, LotCode,
              MaterialID, BuildID, PreviousQty, NewQty,
              ReferenceLotKey, ReferenceLotCode, CreatedBy
            )
            VALUES (
              @InventoryLotID, @TransactionType, GETDATE(), @Quantity,
              @EmployeeID, @Note, @ReferenceNo, @LotKey, @LotCode,
              @MaterialID, @BuildID, @PreviousQty, @NewQty,
              @ReferenceLotKey, @ReferenceLotCode, @CreatedBy
            );
          `);

        remainingToDeduct -= qtyToDeduct;
        totalOutboundQty += qtyToDeduct;
      }
    }

    // 3. Cập nhật phiếu xuất
    await new sql.Request(transaction)
      .input('OutboundID', sql.Int, outboundID)
      .input('TotalQty', sql.Decimal(18, 4), totalOutboundQty)
      .input('ApprovedBy', sql.Int, ApprovedBy)
      .input('CompletedBy', sql.Int, actorId)
      .input('Status', sql.VarChar(20), 'COMPLETED')
      .query(`
        UPDATE dbo.OutboundOrders
        SET TotalQty = @TotalQty,
            Status = @Status,
            ApprovedBy = ISNULL(@ApprovedBy, ApprovedBy),
            CompletedBy = @CompletedBy,
            CompletedAt = SYSUTCDATETIME(),
            UpdatedAt = SYSUTCDATETIME()
        WHERE OutboundID = @OutboundID;
      `);

    await transaction.commit();

    return res.status(201).json({
      success: true,
      data: {
        OutboundID: outboundID,
        SO_No: effectiveSoNo,
        RequesterName: effectiveRequester,
        TotalQty: totalOutboundQty,
        Status: 'COMPLETED',
        LinesProcessed: Lines.length,
      },
      message: 'Tạo phiếu xuất kho FIFO thành công',
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // bỏ qua nếu transaction chưa khởi tạo xong
    }

    console.error('Create outbound order error:', err);
    return res.status(400).json({
      success: false,
      message: err.message || 'Lỗi hệ thống khi tạo phiếu xuất kho',
    });
  }
}

/**
 * GET /api/warehouse/outbound/:OutboundID
 * Lấy chi tiết phiếu xuất và danh sách lô đã xuất
 */
async function getOutboundStatus(req, res) {
  try {
    const pool = await poolPromise;
    const outboundID = parseInt(req.params.OutboundID || req.params.id, 10);

    if (Number.isNaN(outboundID)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid OutboundID',
      });
    }

    const result = await pool.request()
      .input('OutboundID', sql.Int, outboundID)
      .query(`
        SELECT
          o.OutboundID, o.SO_No, o.CustomerName, o.RequestDate, o.RequiredDate,
          o.TotalQty, o.Status, o.ApprovedBy, o.CompletedBy, o.CompletedAt,
          ol.LineID, ol.LotKey, ol.LotCode, ol.MaterialID, ol.BuildID,
          ol.Quantity, ol.RemainingQty, ol.UOM,
          m.MaterialName,
          b.BuildCode
        FROM dbo.OutboundOrders o
        LEFT JOIN dbo.OutboundOrderLines ol ON ol.OutboundID = o.OutboundID
        LEFT JOIN dbo.Materials m ON m.MaterialID = ol.MaterialID
        LEFT JOIN dbo.Builds b ON b.BuildID = ol.BuildID
        WHERE o.OutboundID = @OutboundID
        ORDER BY ol.LineID;
      `);

    if (!result.recordset || result.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy phiếu xuất',
      });
    }

    const firstRow = result.recordset[0];
    const orderInfo = {
      OutboundID: firstRow.OutboundID,
      SO_No: firstRow.SO_No,
      CustomerName: firstRow.CustomerName,
      RequestDate: firstRow.RequestDate,
      RequiredDate: firstRow.RequiredDate,
      TotalQty: firstRow.TotalQty,
      Status: firstRow.Status,
      ApprovedBy: firstRow.ApprovedBy,
      CompletedBy: firstRow.CompletedBy,
      CompletedAt: firstRow.CompletedAt,
    };

    const lines = [];
    const seenLines = new Set();

    for (const row of result.recordset) {
      if (!row.LineID) continue;
      const key = String(row.LineID);
      if (seenLines.has(key)) continue;
      seenLines.add(key);

      lines.push({
        LineID: row.LineID,
        LotKey: row.LotKey,
        LotCode: row.LotCode,
        MaterialID: row.MaterialID,
        BuildID: row.BuildID,
        MaterialName: row.MaterialName || '',
        BuildCode: row.BuildCode || '',
        Quantity: row.Quantity,
        RemainingQty: row.RemainingQty,
        UOM: row.UOM,
      });
    }

    return res.json({
      success: true,
      data: {
        Order: orderInfo,
        Lines: lines,
      },
    });
  } catch (err) {
    console.error('Get outbound status error:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi lấy thông tin phiếu xuất',
    });
  }
}

module.exports = {
  createOutboundOrder,
  getOutboundStatus,
};