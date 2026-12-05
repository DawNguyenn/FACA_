const { sql, poolPromise } = require('../config/db');

const existingColsCache = new Map();
let cachedAllowedTxTypes = null;

async function getTableColumns(transactionOrPool, tableName) {
  if (existingColsCache.has(tableName)) {
    return existingColsCache.get(tableName);
  }
  const req =
    transactionOrPool instanceof sql.Transaction
      ? new sql.Request(transactionOrPool)
      : transactionOrPool.request();

  const res = await req.input('TableName', sql.VarChar(128), tableName).query(`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = @TableName;
  `);
  const cols = new Set((res.recordset || []).map((r) => r.COLUMN_NAME));
  existingColsCache.set(tableName, cols);
  return cols;
}

function pickBestOutboundType(allowedList) {
  const preferred = ['OUT', 'ISSUE', 'PICK', 'PICKING', 'OUTBOUND', 'ADJUSTMENT'];
  for (const p of preferred) {
    if (allowedList.includes(p)) return p;
  }
  return allowedList[0];
}

async function resolveOutboundTransactionType(transaction) {
  if (Array.isArray(cachedAllowedTxTypes) && cachedAllowedTxTypes.length > 0) {
    return pickBestOutboundType(cachedAllowedTxTypes);
  }

  try {
    const res = await new sql.Request(transaction).query(`
      SELECT cc.definition
      FROM sys.check_constraints cc
      JOIN sys.objects o ON cc.parent_object_id = o.object_id
      WHERE cc.name = 'CK_InventoryTransactions_TransactionType'
        AND o.name = 'InventoryTransactions'
        AND OBJECT_SCHEMA_NAME(o.object_id) = 'dbo';
    `);
    const def = String(res.recordset?.[0]?.definition || '');
    const matches = [...def.matchAll(/'([^']+)'/g)].map((m) => m[1].trim().toUpperCase());
    if (matches.length > 0) {
      cachedAllowedTxTypes = matches;
      return pickBestOutboundType(matches);
    }
  } catch (_) {}

  return 'ADJUSTMENT';
}

function toPositiveIntOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function resolveActorId(req, body = {}) {
  return (
    toPositiveIntOrNull(req.user?.userId) ??
    toPositiveIntOrNull(req.user?.user_id) ??
    toPositiveIntOrNull(req.user?.id) ??
    toPositiveIntOrNull(req.user?.employeeId) ??
    toPositiveIntOrNull(req.user?.EmployeeID) ??
    toPositiveIntOrNull(body.EmployeeID ?? body.employeeId) ??
    null
  );
}

async function resolveFallbackEmployeeId(transaction, actorId) {
  if (actorId) return actorId;

  const userCols = await getTableColumns(transaction, 'users');
  if (userCols.has('user_id')) {
    const activeFilter = userCols.has('is_active') ? 'WHERE is_active = 1' : '';
    const res = await new sql.Request(transaction).query(`
      SELECT TOP 1 user_id AS id
      FROM dbo.users
      ${activeFilter}
      ORDER BY user_id ASC;
    `);
    const found = toPositiveIntOrNull(res.recordset?.[0]?.id);
    if (found) return found;
  }

  return 1;
}

/**
 * POST /api/warehouse/picking-request
 * Tạo phiếu yêu cầu xuất/nhặt mẫu Lab với trạng thái PENDING
 */
async function createPickingRequest(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const body = req.body || {};
    const requesterName = String(body.RequesterName ?? body.requesterName ?? '').trim();
    const requiredDateRaw = body.RequiredDate ?? body.requiredDate;
    const sampleTypeHeader = body.SampleType ?? body.sampleType ?? null;
    const remark = body.Remark ?? body.remark ?? null;
    const lines = Array.isArray(body.Lines)
      ? body.Lines
      : Array.isArray(body.lines)
      ? body.lines
      : [];

    const actorId = resolveActorId(req, body);

    if (!requesterName || lines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu thông tin bắt buộc: RequesterName hoặc Lines',
      });
    }

    const requiredDate = requiredDateRaw
      ? String(requiredDateRaw).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const refNo =
      String(body.RefNo ?? body.refNo ?? '').trim() ||
      `LAB-REQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`;

    await transaction.begin();

    const insertReqResult = await new sql.Request(transaction)
      .input('RefNo', sql.NVarChar(100), refNo)
      .input('RequesterName', sql.NVarChar(200), requesterName)
      .input('RequiredDate', sql.Date, requiredDate)
      .input('SampleType', sql.NVarChar(100), sampleTypeHeader)
      .input('Remark', sql.NVarChar(500), remark)
      .input('CreatedBy', sql.Int, actorId)
      .query(`
        INSERT INTO dbo.PickingRequests (
          RefNo, RequesterName, RequiredDate, SampleType, Remark, Status, ConfirmedQty, CreatedBy
        )
        OUTPUT INSERTED.PickingRequestID, INSERTED.RefNo, INSERTED.Status, INSERTED.CreatedAt
        VALUES (
          @RefNo, @RequesterName, @RequiredDate, @SampleType, @Remark, 'PENDING', 0, @CreatedBy
        );
      `);

    const createdHeader = insertReqResult.recordset[0];
    const pickingRequestId = createdHeader.PickingRequestID;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] || {};
      const rawMat = line.MaterialID ?? line.materialId;
      const rawBuild = line.BuildID ?? line.buildId;
      const qty = Number(line.Quantity ?? line.quantity);

      if (!rawMat || Number.isNaN(qty) || qty <= 0) {
        throw new Error(`Dòng yêu cầu thứ ${i + 1} không hợp lệ: thiếu MaterialID hoặc Quantity > 0`);
      }

      const materialId = toPositiveIntOrNull(rawMat);
      if (!materialId) {
        throw new Error(`MaterialID không hợp lệ ở dòng ${i + 1}: ${rawMat}`);
      }

      const buildId = toPositiveIntOrNull(rawBuild);

      const matCheck = await new sql.Request(transaction)
        .input('MaterialID', sql.Int, materialId)
        .query('SELECT MaterialID FROM dbo.Materials WHERE MaterialID = @MaterialID');
      if (!matCheck.recordset || matCheck.recordset.length === 0) {
        throw new Error(`Không tìm thấy vật tư MaterialID=${materialId}`);
      }

      await new sql.Request(transaction)
        .input('PickingRequestID', sql.Int, pickingRequestId)
        .input('MaterialID', sql.Int, materialId)
        .input('BuildID', sql.Int, buildId)
        .input('Quantity', sql.Decimal(18, 4), qty)
        .input('SampleType', sql.NVarChar(100), line.SampleType ?? line.sampleType ?? sampleTypeHeader)
        .input('ModelName', sql.NVarChar(200), line.ModelName ?? line.modelName ?? null)
        .input('Barcode', sql.NVarChar(100), line.Barcode ?? line.barcode ?? null)
        .input('Config', sql.NVarChar(200), line.Config ?? line.config ?? null)
        .input('LotCode', sql.NVarChar(100), line.LotCode ?? line.lotCode ?? null)
        .input('LineOrder', sql.Int, i)
        .query(`
          INSERT INTO dbo.PickingRequestLines (
            PickingRequestID, MaterialID, BuildID, Quantity, ConfirmedQty,
            SampleType, ModelName, Barcode, Config, LotCode, LineOrder
          )
          VALUES (
            @PickingRequestID, @MaterialID, @BuildID, @Quantity, 0,
            @SampleType, @ModelName, @Barcode, @Config, @LotCode, @LineOrder
          );
        `);
    }

    await transaction.commit();

    return res.status(201).json({
      success: true,
      message: 'Tạo phiếu yêu cầu xuất kho thành công',
      data: {
        id: pickingRequestId,
        PickingRequestID: pickingRequestId,
        refNo: createdHeader.RefNo,
        RefNo: createdHeader.RefNo,
        status: createdHeader.Status,
        Status: createdHeader.Status,
        createdAt: createdHeader.CreatedAt,
      },
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    console.error('Create picking request error:', err);
    return res.status(400).json({
      success: false,
      message: err.message || 'Lỗi khi tạo phiếu yêu cầu xuất kho',
    });
  }
}

/**
 * GET /api/warehouse/picking-requests
 * Lấy danh sách phiếu yêu cầu kèm chi tiết Lines
 */
async function getPickingRequests(req, res) {
  try {
    const pool = await poolPromise;
    const statusParam = String(req.query.status || 'PENDING').trim().toUpperCase();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const filterStatus = statusParam && statusParam !== 'ALL' ? statusParam : null;

    const countRes = await pool
      .request()
      .input('Status', sql.VarChar(30), filterStatus)
      .query(`
        SELECT COUNT(*) AS TotalRows
        FROM dbo.PickingRequests
        WHERE (@Status IS NULL OR Status = @Status);
      `);
    const totalRows = Number(countRes.recordset?.[0]?.TotalRows || 0);

    const headersRes = await pool
      .request()
      .input('Status', sql.VarChar(30), filterStatus)
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit)
      .query(`
        SELECT
          PickingRequestID, RefNo, RequesterName, RequiredDate, SampleType,
          Remark, Status, ConfirmedQty, CreatedAt, ConfirmedAt
        FROM dbo.PickingRequests
        WHERE (@Status IS NULL OR Status = @Status)
        ORDER BY CreatedAt DESC, PickingRequestID DESC
        OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
      `);

    const headers = headersRes.recordset || [];
    if (headers.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: { currentPage: page, limit, totalRows },
      });
    }

    const ids = headers.map((h) => toPositiveIntOrNull(h.PickingRequestID)).filter(Boolean);
    const linesRes = await pool.request().query(`
      SELECT
        prl.PickingLineID, prl.PickingRequestID, prl.MaterialID, prl.BuildID,
        prl.Quantity, prl.ConfirmedQty, prl.SampleType, prl.ModelName,
        prl.Barcode, prl.Config, prl.LotCode, prl.LineOrder,
        m.MaterialName, b.BuildCode
      FROM dbo.PickingRequestLines prl
      LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
      LEFT JOIN dbo.Builds b ON b.BuildID = prl.BuildID
      WHERE prl.PickingRequestID IN (${ids.join(',')})
      ORDER BY prl.LineOrder ASC, prl.PickingLineID ASC;
    `);

    const linesByReq = new Map();
    for (const l of linesRes.recordset || []) {
      if (!linesByReq.has(l.PickingRequestID)) {
        linesByReq.set(l.PickingRequestID, []);
      }
      linesByReq.get(l.PickingRequestID).push({
        id: l.PickingLineID,
        MaterialID: l.MaterialID,
        MaterialName: l.MaterialName || '',
        BuildID: l.BuildID,
        BuildCode: l.BuildCode || '',
        Quantity: Number(l.Quantity),
        ConfirmedQty: Number(l.ConfirmedQty || 0),
        SampleType: l.SampleType,
        ModelName: l.ModelName,
        Barcode: l.Barcode,
        Config: l.Config,
        LotCode: l.LotCode,
      });
    }

    const data = headers.map((h) => {
      const reqLines = linesByReq.get(h.PickingRequestID) || [];
      const totalRequested = reqLines.reduce((sum, item) => sum + Number(item.Quantity || 0), 0);
      const firstLine = reqLines[0] || {};
      return {
        id: h.PickingRequestID,
        PickingRequestID: h.PickingRequestID,
        refNo: h.RefNo,
        RefNo: h.RefNo,
        requesterName: h.RequesterName,
        RequesterName: h.RequesterName,
        requiredDate: h.RequiredDate,
        RequiredDate: h.RequiredDate,
        sampleType: h.SampleType || firstLine.SampleType || null,
        SampleType: h.SampleType || firstLine.SampleType || null,
        buildId: firstLine.BuildID ?? null,
        BuildID: firstLine.BuildID ?? null,
        quantity: totalRequested,
        Quantity: totalRequested,
        confirmedQty: Number(h.ConfirmedQty || 0),
        ConfirmedQty: Number(h.ConfirmedQty || 0),
        status: h.Status,
        Status: h.Status,
        remark: h.Remark,
        createdAt: h.CreatedAt,
        CreatedAt: h.CreatedAt,
        confirmedAt: h.ConfirmedAt,
        Lines: reqLines,
      };
    });

    return res.json({
      success: true,
      data,
      pagination: { currentPage: page, limit, totalRows },
    });
  } catch (err) {
    console.error('Get picking requests error:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi khi tải danh sách phiếu yêu cầu xuất kho',
    });
  }
}

/**
 * GET /api/warehouse/picking-request/:id
 * Lấy chi tiết 1 phiếu yêu cầu kèm các dòng mẫu
 */
async function getPickingRequestById(req, res) {
  try {
    const id = toPositiveIntOrNull(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: 'ID phiếu yêu cầu không hợp lệ' });
    }

    const pool = await poolPromise;
    const reqRes = await pool
      .request()
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WHERE PickingRequestID = @ID');

    if (!reqRes.recordset || reqRes.recordset.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const linesRes = await pool
      .request()
      .input('ID', sql.Int, id)
      .query(`
        SELECT prl.*, m.MaterialName, b.BuildCode
        FROM dbo.PickingRequestLines prl
        LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
        LEFT JOIN dbo.Builds b ON b.BuildID = prl.BuildID
        WHERE prl.PickingRequestID = @ID
        ORDER BY prl.LineOrder ASC, prl.PickingLineID ASC;
      `);

    return res.json({
      success: true,
      data: {
        ...reqRes.recordset[0],
        id: reqRes.recordset[0].PickingRequestID,
        Lines: linesRes.recordset || [],
      },
    });
  } catch (err) {
    console.error('Get picking request by id error:', err);
    return res.status(500).json({ success: false, message: 'Lỗi khi lấy chi tiết phiếu yêu cầu' });
  }
}

/**
 * PUT /api/warehouse/picking-request/:id
 * Cập nhật trạng thái phiếu yêu cầu mẫu Lab (KHÔNG trừ tồn kho trên dbo.InventoryLots)
 */
async function updatePickingRequest(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const id = toPositiveIntOrNull(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: 'ID phiếu yêu cầu không hợp lệ' });
    }

    const body = req.body || {};
    const nextStatus = String(body.status ?? body.Status ?? 'CONFIRMED').trim().toUpperCase();
    const rawConfirmedQty = body.confirmedQty ?? body.ConfirmedQty;
    const actorId = resolveActorId(req, body);

    if (!['IN_PROGRESS', 'DELIVERED', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Trạng thái cập nhật không hợp lệ',
      });
    }

    await transaction.begin();

    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WHERE PickingRequestID = @ID');

    if (!headerRes.recordset || headerRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const order = headerRes.recordset[0];
    if (order.Status === 'COMPLETED' || order.Status === 'CANCELLED') {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Phiếu ${order.RefNo} đã ở trạng thái ${order.Status}, không thể cập nhật`,
      });
    }

    const linesRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query(`
        SELECT prl.*, m.MaterialName, b.BuildCode
        FROM dbo.PickingRequestLines prl
        LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
        LEFT JOIN dbo.Builds b ON b.BuildID = prl.BuildID
        WHERE prl.PickingRequestID = @ID
        ORDER BY prl.LineOrder ASC, prl.PickingLineID ASC;
      `);

    const lines = linesRes.recordset || [];
    const totalRequested = lines.reduce((s, l) => s + Number(l.Quantity || 0), 0);

    if (nextStatus === 'CANCELLED') {
      await new sql.Request(transaction)
        .input('ID', sql.Int, id)
        .input('Status', sql.VarChar(30), 'CANCELLED')
        .input('ConfirmedBy', sql.Int, employeeId)
        .query(`
          UPDATE dbo.PickingRequests
          SET Status = @Status,
              ConfirmedBy = @ConfirmedBy,
              UpdatedAt = SYSUTCDATETIME()
          WHERE PickingRequestID = @ID;
        `);

      await transaction.commit();
      return res.json({
        success: true,
        message: 'Đã hủy phiếu yêu cầu xuất kho',
        data: { id, refNo: order.RefNo, status: 'CANCELLED', confirmedQty: 0 },
      });
    }

    const targetConfirmQty =
      rawConfirmedQty !== undefined && rawConfirmedQty !== null && rawConfirmedQty !== ''
        ? Number(rawConfirmedQty)
        : totalRequested;

    if (Number.isNaN(targetConfirmQty) || targetConfirmQty <= 0) {
      throw new Error('Số lượng xác nhận phải lớn hơn 0');
    }

    let actualPickedTotal = 0;
    for (const line of lines) {
      const lineQty = Number(line.ConfirmedQty ?? line.Quantity ?? 0);
      if (Number.isNaN(lineQty) || lineQty <= 0) continue;

      await new sql.Request(transaction)
        .input('LineID', sql.Int, line.PickingLineID)
        .input('ConfirmedQty', sql.Decimal(18, 4), lineQty)
        .query(`
          UPDATE dbo.PickingRequestLines
          SET ConfirmedQty = @ConfirmedQty
          WHERE PickingLineID = @LineID;
        `);
      actualPickedTotal += lineQty;
    }

    const updateFields = [
      'Status = @Status',
      'ConfirmedQty = @ConfirmedQty',
      'ConfirmedBy = @ConfirmedBy',
      'ConfirmedAt = SYSUTCDATETIME()',
      'UpdatedAt = SYSUTCDATETIME()',
    ];
    if (nextStatus === 'DELIVERED') updateFields.push('DeliveredAt = SYSUTCDATETIME()');
    if (nextStatus === 'COMPLETED') updateFields.push('ReceivedAt = SYSUTCDATETIME()');

    await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('Status', sql.VarChar(30), nextStatus)
      .input('ConfirmedQty', sql.Decimal(18, 4), actualPickedTotal)
      .input('ConfirmedBy', sql.Int, employeeId)
      .query(`
        UPDATE dbo.PickingRequests
        SET ${updateFields.join(', ')}
        WHERE PickingRequestID = @ID;
      `);

    await transaction.commit();

    return res.json({
      success: true,
      message: `Cập nhật phiếu yêu cầu mẫu Lab thành công (${nextStatus})`,
      data: {
        id,
        PickingRequestID: id,
        refNo: order.RefNo,
        RefNo: order.RefNo,
        status: nextStatus,
        Status: nextStatus,
        confirmedQty: actualPickedTotal,
        ConfirmedQty: actualPickedTotal,
      },
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    console.error('Update picking request error:', err);
    return res.status(400).json({
      success: false,
      message: err.message || 'Lỗi khi xác nhận phiếu yêu cầu xuất kho',
    });
  }
}

/**
 * GET /api/warehouse/inventory-transactions
 * Lấy lịch sử giao dịch kho (hỗ trợ phân trang và lọc)
 */
async function getInventoryTransactions(req, res) {
  try {
    const pool = await poolPromise;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const transactionType = String(req.query.transactionType || '').trim() || null;
    const materialName = String(req.query.materialName || '').trim() || null;
    const lotCode = String(req.query.lotCode || '').trim() || null;
    const startDate = String(req.query.startDate || '').trim() || null;
    const endDate = String(req.query.endDate || '').trim() || null;

    const txCols = await getTableColumns(pool, 'InventoryTransactions');
    const userCols = await getTableColumns(pool, 'users');
    const invLotCols = await getTableColumns(pool, 'InventoryLots');

    const hasInvLotRecordId = invLotCols.has('LotRecordId');
    const hasInvLotIDCol = invLotCols.has('Lot_ID');
    const hasInvMaterialID = invLotCols.has('MaterialID');

    const invJoin =
      hasInvLotRecordId && txCols.has('InventoryLotID')
        ? 'LEFT JOIN dbo.InventoryLots l ON l.LotRecordId = t.InventoryLotID'
        : hasInvLotIDCol && txCols.has('LotCode')
        ? 'LEFT JOIN dbo.InventoryLots l ON l.Lot_ID = t.LotCode'
        : '';

    const matExpr = txCols.has('MaterialName')
      ? 'COALESCE(t.MaterialName, m.MaterialName)'
      : 'm.MaterialName';
    const lotExpr = txCols.has('LotCode')
      ? `COALESCE(t.LotCode, ${hasInvLotIDCol && invJoin ? 'l.Lot_ID' : 'NULL'})`
      : hasInvLotIDCol && invJoin
      ? 'l.Lot_ID'
      : 'NULL';
    const dateExpr =
      txCols.has('TransactionDate') && txCols.has('CreatedAt')
        ? 'COALESCE(t.TransactionDate, t.CreatedAt)'
        : txCols.has('TransactionDate')
        ? 't.TransactionDate'
        : txCols.has('CreatedAt')
        ? 't.CreatedAt'
        : 'GETDATE()';

    const pkCol = txCols.has('TransactionID')
      ? 't.TransactionID'
      : txCols.has('id')
      ? 't.id'
      : '(SELECT NULL)';

    const userJoin =
      txCols.has('CreatedBy') && userCols.has('user_id') && userCols.has('full_name')
        ? 'LEFT JOIN dbo.users u ON u.user_id = t.CreatedBy'
        : '';
    const createdBySelect = userJoin ? 'u.full_name AS CreatedByName' : 'NULL AS CreatedByName';

    const buildFilteredRequest = () =>
      pool
        .request()
        .input('TransactionType', sql.VarChar(50), transactionType)
        .input('MaterialName', sql.NVarChar(200), materialName ? `%${materialName}%` : null)
        .input('LotCode', sql.NVarChar(100), lotCode ? `%${lotCode}%` : null)
        .input('StartDate', sql.Date, startDate)
        .input('EndDate', sql.Date, endDate);

    const whereClause = `
      WHERE (@TransactionType IS NULL OR t.TransactionType = @TransactionType)
        AND (@MaterialName IS NULL OR ${matExpr} LIKE @MaterialName)
        AND (@LotCode IS NULL OR ${lotExpr} LIKE @LotCode)
        AND (@StartDate IS NULL OR CAST(${dateExpr} AS DATE) >= @StartDate)
        AND (@EndDate IS NULL OR CAST(${dateExpr} AS DATE) <= @EndDate)
    `;

    const countRes = await buildFilteredRequest().query(`
      SELECT COUNT(*) AS TotalRows
      FROM dbo.InventoryTransactions t
      ${invJoin}
      LEFT JOIN dbo.Materials m ON m.MaterialID = COALESCE(${txCols.has('MaterialID') ? 't.MaterialID' : 'NULL'}, ${hasInvMaterialID && invJoin ? 'l.MaterialID' : 'NULL'})
      ${whereClause};
    `);
    const totalRows = Number(countRes.recordset?.[0]?.TotalRows || 0);

    const dataRes = await buildFilteredRequest()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit)
      .query(`
        SELECT
          t.*,
          ${dateExpr} AS EffectiveTransactionDate,
          ${matExpr} AS ResolvedMaterialName,
          ${lotExpr} AS ResolvedLotCode,
          ${createdBySelect}
        FROM dbo.InventoryTransactions t
        ${invJoin}
        LEFT JOIN dbo.Materials m ON m.MaterialID = COALESCE(${txCols.has('MaterialID') ? 't.MaterialID' : 'NULL'}, ${hasInvMaterialID && invJoin ? 'l.MaterialID' : 'NULL'})
        ${userJoin}
        ${whereClause}
        ORDER BY ${dateExpr} DESC, ${pkCol} DESC
        OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
      `);

    const rows = (dataRes.recordset || []).map((r) => ({
      ...r,
      MaterialName: r.ResolvedMaterialName,
      LotCode: r.ResolvedLotCode,
    }));

    return res.json({
      success: true,
      data: rows,
      pagination: { currentPage: page, limit, totalRows },
    });
  } catch (err) {
    console.error('Get inventory transactions error:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi khi tải lịch sử giao dịch kho: ' + err.message,
    });
  }
}

/**
 * POST /api/warehouse/picking-request/:id/deliver
 * Lab bàn giao mẫu: chuyển trạng thái PENDING/IN_PROGRESS -> DELIVERED.
 * KHÔNG trừ tồn kho trên dbo.InventoryLots.
 */
async function deliverPickingRequest(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const id = toPositiveIntOrNull(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: 'ID phiếu yêu cầu không hợp lệ' });
    }

    const body = req.body || {};
    const actorId = resolveActorId(req, body);
    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

    await transaction.begin();

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WHERE PickingRequestID = @ID');

    if (!headerRes.recordset || headerRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const order = headerRes.recordset[0];
    if (order.Status !== 'PENDING' && order.Status !== 'IN_PROGRESS') {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Chỉ có thể bàn giao mẫu khi phiếu ở trạng thái PENDING hoặc IN_PROGRESS (hiện tại: ${order.Status})`,
      });
    }

    await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('Status', sql.VarChar(30), 'DELIVERED')
      .input('DeliveredBy', sql.Int, employeeId)
      .query(`
        UPDATE dbo.PickingRequests
        SET Status = @Status,
            DeliveredBy = @DeliveredBy,
            DeliveredAt = SYSUTCDATETIME(),
            UpdatedAt = SYSUTCDATETIME()
        WHERE PickingRequestID = @ID;
      `);

    await transaction.commit();

    return res.json({
      success: true,
      message: 'Đã bàn giao mẫu sang Lab',
      data: { id, PickingRequestID: id, refNo: order.RefNo, status: 'DELIVERED' },
    });
  } catch (err) {
    try { await transaction.rollback(); } catch (_) {}
    console.error('Deliver picking request error:', err);
    return res.status(500).json({ success: false, message: 'Lỗi khi bàn giao mẫu', error: err.message });
  }
}

/**
 * POST /api/warehouse/picking-request/:id/analysis
 * Tạo/cập nhật bản ghi phân tích mẫu theo Barcode trong dbo.issues.
 * KHÔNG cộng/trừ tồn kho kho.
 */
async function createLabAnalysis(req, res) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    const id = toPositiveIntOrNull(req.params.id);
    if (!id) {
      return res.status(400).json({ success: false, message: 'ID phiếu yêu cầu không hợp lệ' });
    }

    const body = req.body || {};
    const {
      Barcode,
      Model,
      Sample_Type,
      Received_Date,
      Analysis_Status,
      Failure_Type,
      DRI_FA,
      Note,
    } = body;
    const actorId = resolveActorId(req, body);

    if (!Barcode) {
      return res.status(400).json({ success: false, message: 'Barcode là bắt buộc' });
    }

    await transaction.begin();

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WHERE PickingRequestID = @ID');

    if (!headerRes.recordset || headerRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const order = headerRes.recordset[0];
    if (order.Status !== 'DELIVERED' && order.Status !== 'IN_PROGRESS') {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Chỉ có thể tạo phân tích mẫu khi phiếu ở trạng thái DELIVERED hoặc IN_PROGRESS (hiện tại: ${order.Status})`,
      });
    }

    const lineRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('Barcode', sql.NVarChar(100), Barcode)
      .query(`
        SELECT TOP 1 PickingLineID, Barcode, ModelName, SampleType
        FROM dbo.PickingRequestLines
        WHERE PickingRequestID = @ID AND Barcode = @Barcode;
      `);

    if (!lineRes.recordset || lineRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Barcode ${Barcode} không thuộc bất kỳ dòng mẫu nào của phiếu ${order.RefNo}`,
      });
    }

    const line = lineRes.recordset[0];
    const resolvedModel = Model || line.ModelName || null;
    const resolvedSampleType = Sample_Type || line.SampleType || null;
    const resolvedReceivedDate = Received_Date ? String(Received_Date).slice(0, 10) : null;
    const resolvedAnalysisStatus = Analysis_Status || 'PENDING';

    const existingIssueRes = await new sql.Request(transaction)
      .input('Barcode', sql.NVarChar(100), Barcode)
      .query('SELECT TOP 1 issue_id, status FROM dbo.issues WHERE Barcode = @Barcode ORDER BY created_at DESC');

    let issueId;
    if (existingIssueRes.recordset && existingIssueRes.recordset.length > 0) {
      issueId = existingIssueRes.recordset[0].issue_id;
      await new sql.Request(transaction)
        .input('id', sql.Int, issueId)
        .input('Model', sql.NVarChar(150), resolvedModel)
        .input('Sample_Type', sql.NVarChar(100), resolvedSampleType)
        .input('Received_Date', sql.Date, resolvedReceivedDate)
        .input('Analysis_Status', sql.NVarChar(50), resolvedAnalysisStatus)
        .input('Failure_Type', sql.NVarChar(100), Failure_Type || null)
        .input('DRI_FA', sql.NVarChar(150), DRI_FA || null)
        .input('Note', sql.NVarChar(sql.MAX), Note || null)
        .query(`
          UPDATE dbo.issues
          SET Model = @Model,
              Sample_Type = @Sample_Type,
              Received_Date = @Received_Date,
              Analysis_Status = @Analysis_Status,
              Failure_Type = @Failure_Type,
              DRI_FA = @DRI_FA,
              Note = @Note,
              updated_at = GETDATE()
          WHERE issue_id = @id;
        `);
    } else {
      const insertRes = await new sql.Request(transaction)
        .input('title', sql.NVarChar(255), `Phân tích mẫu Lab: ${Barcode}`)
        .input('category_id', sql.Int, null)
        .input('config_name', sql.VarChar(100), line.ModelName || null)
        .input('process_step', sql.NVarChar(100), 'LAB_ANALYSIS')
        .input('symptom', sql.NVarChar(sql.MAX), `Yêu cầu phân tích mẫu từ phiếu ${order.RefNo}`)
        .input('root_cause', sql.NVarChar(sql.MAX), null)
        .input('solution', sql.NVarChar(sql.MAX), null)
        .input('created_by', sql.Int, actorId || 1)
        .input('Barcode', sql.NVarChar(100), Barcode)
        .input('Model', sql.NVarChar(150), resolvedModel)
        .input('Sample_Type', sql.NVarChar(100), resolvedSampleType)
        .input('Received_Date', sql.Date, resolvedReceivedDate)
        .input('Analysis_Status', sql.NVarChar(50), resolvedAnalysisStatus)
        .input('Failure_Type', sql.NVarChar(100), Failure_Type || null)
        .input('DRI_FA', sql.NVarChar(150), DRI_FA || null)
        .input('Note', sql.NVarChar(sql.MAX), Note || null)
        .query(`
          INSERT INTO dbo.issues (
            title, category_id, config_name, process_step, symptom, root_cause, solution,
            created_by, Barcode, Model, Sample_Type, Received_Date, Analysis_Status,
            Failure_Type, DRI_FA, Note
          )
          OUTPUT INSERTED.issue_id
          VALUES (
            @title, @category_id, @config_name, @process_step, @symptom, @root_cause, @solution,
            @created_by, @Barcode, @Model, @Sample_Type, @Received_Date, @Analysis_Status,
            @Failure_Type, @DRI_FA, @Note
          );
        `);
      issueId = insertRes.recordset[0].issue_id;
    }

    await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('AnalysisIssueId', sql.Int, issueId)
      .query(`
        UPDATE dbo.PickingRequests
        SET AnalysisIssueId = @AnalysisIssueId,
            UpdatedAt = SYSUTCDATETIME()
        WHERE PickingRequestID = @ID;
      `);

    await transaction.commit();

    return res.json({
      success: true,
      message: `Đã tạo/cập nhật bản ghi phân tích mẫu cho Barcode ${Barcode}`,
      data: {
        id,
        PickingRequestID: id,
        refNo: order.RefNo,
        Barcode,
        issueId,
        Analysis_Status: resolvedAnalysisStatus,
      },
    });
  } catch (err) {
    try { await transaction.rollback(); } catch (_) {}
    console.error('Create lab analysis error:', err);
    return res.status(500).json({ success: false, message: 'Lỗi khi tạo bản ghi phân tích mẫu', error: err.message });
  }
}

module.exports = {
  resolveOutboundTransactionType,
  createPickingRequest,
  getPickingRequests,
  getPickingRequestById,
  updatePickingRequest,
  getInventoryTransactions,
  deliverPickingRequest,
  createLabAnalysis,
};