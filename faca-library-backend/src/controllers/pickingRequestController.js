const { canTransition, confirmedLines } = require('../services/pickingPolicy');
const { sql, poolPromise } = require('../config/db');
const { ROLES } = require('../utils/roles');
const {
  NOTIFICATION_TYPES,
  REFERENCE_TYPES,
  getUserIdsByRoles,
  createNotificationsSafe,
} = require('../services/notificationService');
const {
  getTableColumns,
  toPositiveIntOrNull,
  resolveActorId,
  resolveFallbackEmployeeId,
} = require('../utils/dbHelpers');
const { parsePagination, buildPaginatedResponse } = require('../utils/pagination');
const { buildLabRowPayload, upsertLabSampleRecord, syncItemsToLab } = require('../services/labSyncService');

function normalizeModuleType(raw) {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'LEFTOVER' || upper === 'LO') return 'LEFTOVER';
  return 'LAB';
}

function isLeftoverRef(refNo) {
  return String(refNo || '').trim().toUpperCase().startsWith('LO-');
}

let cachedAllowedTxTypes = null;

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

/**
 * Ghi lịch sử mẫu Lab vào bảng dbo.InventoryTransactions mới (không dùng tồn kho lô).
 */
async function insertLabInventoryTransactions(transaction, entries = []) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return;

  const txCols = await getTableColumns(transaction, 'InventoryTransactions');
  const hasConfirmedQtyCol = txCols.has('ConfirmedQty');

  for (const item of list) {
    const txType = String(item.TransactionType || 'LAB_PICKING').trim().toUpperCase();
    const refNo = item.ReferenceNo ? String(item.ReferenceNo).trim() : null;
    const barcode = item.Barcode ? String(item.Barcode).trim() : null;
    const vcmId = item.VCM_ID ? String(item.VCM_ID).trim() : null;
    const sampleType = item.SampleType ? String(item.SampleType).trim() : null;
    const modelName = item.ModelName ? String(item.ModelName).trim() : null;
    const config = item.Config ? String(item.Config).trim() : null;

    const rawQty = Number(item.Quantity);
    const quantity = Number.isNaN(rawQty) || rawQty <= 0 ? 1 : Math.round(rawQty);

    const defaultConfirmedQty = ['LAB_PICKING', 'PENDING', 'CANCELLED'].includes(txType)
      ? 0
      : quantity;
    const rawConfirmedQty = Number(item.ConfirmedQty);
    const confirmedQty =
      item.ConfirmedQty !== undefined &&
      item.ConfirmedQty !== null &&
      !Number.isNaN(rawConfirmedQty) &&
      rawConfirmedQty >= 0
        ? Math.round(rawConfirmedQty)
        : defaultConfirmedQty;

    const analysisStatus = item.AnalysisStatus
      ? String(item.AnalysisStatus).trim().toUpperCase()
      : null;
    const requesterName = item.RequesterName
      ? String(item.RequesterName).trim()
      : null;
    const receiverName = item.ReceiverName
      ? String(item.ReceiverName).trim()
      : null;
    const note = item.Note ? String(item.Note).trim() : null;

    const dri =
      item.DRI !== undefined && item.DRI !== null && !Number.isNaN(Number(item.DRI))
        ? Number(item.DRI)
        : null;
    const employeeId =
      item.EmployeeID !== undefined &&
      item.EmployeeID !== null &&
      !Number.isNaN(Number(item.EmployeeID))
        ? Number(item.EmployeeID)
        : null;
    const createdBy =
      item.CreatedBy !== undefined &&
      item.CreatedBy !== null &&
      !Number.isNaN(Number(item.CreatedBy))
        ? Number(item.CreatedBy)
        : employeeId;

    const parsedDate = item.TransactionDate ? new Date(item.TransactionDate) : null;
    const hasValidDate = parsedDate && !Number.isNaN(parsedDate.getTime());

    const req = new sql.Request(transaction)
      .input('TransactionType', sql.VarChar(50), txType)
      .input('ReferenceNo', sql.NVarChar(60), refNo)
      .input('Barcode', sql.NVarChar(100), barcode)
      .input('VCM_ID', sql.NVarChar(100), vcmId)
      .input('SampleType', sql.NVarChar(100), sampleType)
      .input('ModelName', sql.NVarChar(150), modelName)
      .input('Config', sql.NVarChar(150), config)
      .input('Quantity', sql.Int, quantity)
      .input('AnalysisStatus', sql.NVarChar(50), analysisStatus)
      .input('RequesterName', sql.NVarChar(150), requesterName)
      .input('ReceiverName', sql.NVarChar(150), receiverName)
      .input('DRI', sql.Int, dri)
      .input('EmployeeID', sql.Int, employeeId)
      .input('Note', sql.NVarChar(sql.MAX), note)
      .input('CreatedBy', sql.Int, createdBy);

    if (hasConfirmedQtyCol) {
      req.input('ConfirmedQty', sql.Int, confirmedQty);
    }

    const insertCols = [
      'TransactionType',
      'ReferenceNo',
      'Barcode',
      'VCM_ID',
      'SampleType',
      'ModelName',
      'Config',
      'Quantity',
    ];
    const insertVals = [
      '@TransactionType',
      '@ReferenceNo',
      '@Barcode',
      '@VCM_ID',
      '@SampleType',
      '@ModelName',
      '@Config',
      '@Quantity',
    ];

    if (hasConfirmedQtyCol) {
      insertCols.push('ConfirmedQty');
      insertVals.push('@ConfirmedQty');
    }

    insertCols.push(
      'AnalysisStatus',
      'RequesterName',
      'ReceiverName',
      'DRI',
      'EmployeeID',
      'Note',
      'TransactionDate',
      'CreatedBy',
      'CreatedAt'
    );

    if (hasValidDate) {
      req.input('TransactionDate', sql.DateTime2(3), parsedDate);
      insertVals.push(
        '@AnalysisStatus',
        '@RequesterName',
        '@ReceiverName',
        '@DRI',
        '@EmployeeID',
        '@Note',
        '@TransactionDate',
        '@CreatedBy',
        'SYSUTCDATETIME()'
      );
    } else {
      insertVals.push(
        '@AnalysisStatus',
        '@RequesterName',
        '@ReceiverName',
        '@DRI',
        '@EmployeeID',
        '@Note',
        'SYSUTCDATETIME()',
        '@CreatedBy',
        'SYSUTCDATETIME()'
      );
    }

    await req.query(`
      INSERT INTO dbo.InventoryTransactions (${insertCols.join(', ')})
      VALUES (${insertVals.join(', ')});
    `);
  }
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

    const requestedRefNo = String(body.RefNo ?? body.refNo ?? '').trim();
    const isLeftoverReq =
      normalizeModuleType(body.moduleType ?? body.ModuleType) === 'LEFTOVER' ||
      isLeftoverRef(requestedRefNo);
    const refPrefix = isLeftoverReq ? 'LO-REQ' : 'LAB-REQ';
    const refNo =
      requestedRefNo ||
      `${refPrefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000
      )}`;

    await transaction.begin();
    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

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
    const labItems = [];

    const prLineCols = await getTableColumns(transaction, 'PickingRequestLines');
    const hasVcmIdCol = prLineCols.has('VCM_ID');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] || {};
      const rawMat = line.MaterialID ?? line.materialId;
      const rawBuild = line.BuildID ?? line.buildId;
      const rawBarcode = line.Barcode ?? line.barcode;
      const rawVcmId = line.VCM_ID ?? line.VcmID ?? line.vcmId ?? line.VCMID;
      const rawModel = line.Model ?? line.ModelName ?? line.modelName ?? line.model;
      const rawSampleType = line.Sample_Type ?? line.SampleType ?? line.sampleType ?? sampleTypeHeader;
      const rawConfig = line.Config ?? line.config ?? null;

      const qty = Number(line.Quantity ?? line.quantity ?? 1);

      if (Number.isNaN(qty) || qty <= 0) {
        throw new Error(`Dòng yêu cầu thứ ${i + 1} không hợp lệ: Quantity phải lớn hơn 0`);
      }

      const hasMat = rawMat !== undefined && rawMat !== null && String(rawMat).trim() !== '';
      const hasBarcode = rawBarcode !== undefined && rawBarcode !== null && String(rawBarcode).trim() !== '';
      const hasVcmId = rawVcmId !== undefined && rawVcmId !== null && String(rawVcmId).trim() !== '';
      const hasModel = rawModel !== undefined && rawModel !== null && String(rawModel).trim() !== '';

      if (!hasMat && !hasBarcode && !hasVcmId && !hasModel) {
        throw new Error(
          `Dòng yêu cầu thứ ${i + 1} thiếu hết MaterialID, Barcode, VCM_ID và Model. Vui lòng điền ít nhất một trường để xác định mẫu Lab.`
        );
      }

      let materialId = null;
      let materialName = null;
      if (hasMat) {
        materialId = toPositiveIntOrNull(rawMat);
        if (!materialId) {
          throw new Error(`MaterialID không hợp lệ ở dòng ${i + 1}: ${rawMat}`);
        }

        const matCheck = await new sql.Request(transaction)
          .input('MaterialID', sql.Int, materialId)
          .query('SELECT MaterialID, MaterialName FROM dbo.Materials WHERE MaterialID = @MaterialID');
        if (!matCheck.recordset || matCheck.recordset.length === 0) {
          throw new Error(`Không tìm thấy vật tư MaterialID=${materialId}`);
        }
        materialName = matCheck.recordset[0].MaterialName || null;
      }

      const buildId = toPositiveIntOrNull(rawBuild);

      const lineReq = new sql.Request(transaction)
        .input('PickingRequestID', sql.Int, pickingRequestId)
        .input('MaterialID', sql.Int, materialId)
        .input('BuildID', sql.Int, buildId)
        .input('Quantity', sql.Decimal(18, 4), qty)
        .input('SampleType', sql.NVarChar(100), rawSampleType)
        .input('ModelName', sql.NVarChar(200), rawModel ?? null)
        .input('Barcode', sql.NVarChar(100), rawBarcode ?? null)
        .input('Config', sql.NVarChar(200), rawConfig)
        .input('LotCode', sql.NVarChar(100), line.LotCode ?? line.lotCode ?? null)
        .input('LineOrder', sql.Int, i);

      const lineInsertCols = [
        'PickingRequestID',
        'MaterialID',
        'BuildID',
        'Quantity',
        'ConfirmedQty',
        'SampleType',
        'ModelName',
        'Barcode',
        'Config',
        'LotCode',
        'LineOrder',
      ];
      const lineInsertVals = [
        '@PickingRequestID',
        '@MaterialID',
        '@BuildID',
        '@Quantity',
        '0',
        '@SampleType',
        '@ModelName',
        '@Barcode',
        '@Config',
        '@LotCode',
        '@LineOrder',
      ];

      if (hasVcmIdCol) {
        lineReq.input('VCM_ID', sql.NVarChar(100), rawVcmId || null);
        lineInsertCols.push('VCM_ID');
        lineInsertVals.push('@VCM_ID');
      }

      await lineReq.query(`
        INSERT INTO dbo.PickingRequestLines (${lineInsertCols.join(', ')})
        VALUES (${lineInsertVals.join(', ')});
      `);

      labItems.push({
        ...line,
        Model: rawModel ?? materialName,
        Sample_Type: rawSampleType,
        Barcode: rawBarcode ?? null,
        VCM_ID: rawVcmId ?? null,
        Config: rawConfig,
        Received_Date: line.Received_Date ?? line.receivedDate ?? requiredDate,
        Receiver: line.Receiver ?? line.receiver ?? requesterName,
        DRI_FA: line.DRI_FA ?? line.driFa ?? line.dri ?? requesterName,
        Analysis_Status: line.Analysis_Status ?? line.analysisStatus ?? 'PENDING',
        Note: line.Note ?? line.note ?? remark ?? null,
        Quantity: qty,
      });
    }

    await transaction.commit();

    // Trigger thong bao cho nhom Warehouse Staff & Admin khi co phieu nhat mau moi (Lab / LeftOver)
    const areaLabel = isLeftoverReq ? 'LeftOver' : 'Lab';
    const labWhRecipients = await getUserIdsByRoles(pool, [ROLES.WAREHOUSE, ROLES.ADMIN]).catch(error => {
      console.error('Không tải được người nhận thông báo phiếu', pickingRequestId, error);
      return [];
    });
    await createNotificationsSafe(pool, labWhRecipients, {
      senderUserId: actorId,
      type: NOTIFICATION_TYPES.LAB_PICKING_NEW,
      referenceType: REFERENCE_TYPES.LAB_PICKING,
      referenceId: pickingRequestId,
      title: `Yêu cầu nhặt mẫu ${areaLabel} mới #${createdHeader.RefNo}`,
      message: `${requesterName} vừa gửi yêu cầu nhặt mẫu ${areaLabel} #${createdHeader.RefNo} đang chờ Kho xác nhận tại Quản lý nhặt hàng ${areaLabel}.`,
    });

    // Theo quy trinh kiem duyet: buoc Tao phieu CHi luu PickingRequests (Status = 'PENDING')
    // va PickingRequestLines. TUYET DOI KHONG day thang vao dbo.issues / InventoryTransactions
    // truoc khi Warehouse Staff xac nhan tai trang Quan ly nhat hang.
    return res.status(201).json({
      success: true,
      message: `Đã gửi phiếu yêu cầu lấy mẫu ${areaLabel}, đang chờ nhân viên kho xác nhận tại Quản lý nhặt hàng ${areaLabel}`,
      data: {
        id: pickingRequestId,
        PickingRequestID: pickingRequestId,
        refNo: createdHeader.RefNo,
        RefNo: createdHeader.RefNo,
        status: createdHeader.Status,
        Status: createdHeader.Status,
        createdAt: createdHeader.CreatedAt,
        syncedIssueIds: [],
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
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
    const moduleType = normalizeModuleType(req.query.moduleType);
    const sampleType = String(req.query.sampleType || '').trim();
    const model = String(req.query.model || '').trim();
    const config = String(req.query.config || '').trim();
    const keyword = String(req.query.keyword || req.query.barcode || '').trim();
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();

    const filterStatus = statusParam && statusParam !== 'ALL' ? statusParam : null;
    const prLineCols = await getTableColumns(pool, 'PickingRequestLines');
    const hasVcmIdCol = prLineCols.has('VCM_ID');

    const commonClauses = ['1 = 1'];
    const baseReq = pool.request();
    const summaryReq = pool.request();

    const addCommon = (clause, name, type, value) => {
      commonClauses.push(clause);
      if (name) {
        baseReq.input(name, type, value);
        summaryReq.input(name, type, value);
      }
    };

    if (moduleType === 'LEFTOVER') {
      addCommon("UPPER(ISNULL(pr.RefNo, '')) LIKE 'LO-%'");
    } else {
      addCommon("UPPER(ISNULL(pr.RefNo, '')) NOT LIKE 'LO-%'");
    }

    if (sampleType) {
      addCommon(
        `(pr.SampleType = @SampleType OR EXISTS (SELECT 1 FROM dbo.PickingRequestLines l WHERE l.PickingRequestID = pr.PickingRequestID AND l.SampleType = @SampleType))`,
        'SampleType',
        sql.NVarChar(100),
        sampleType
      );
    }
    if (model) {
      addCommon(
        `EXISTS (SELECT 1 FROM dbo.PickingRequestLines l WHERE l.PickingRequestID = pr.PickingRequestID AND ISNULL(l.ModelName, '') LIKE @Model)`,
        'Model',
        sql.NVarChar(150),
        `%${model}%`
      );
    }
    if (config) {
      addCommon(
        `EXISTS (SELECT 1 FROM dbo.PickingRequestLines l WHERE l.PickingRequestID = pr.PickingRequestID AND ISNULL(l.Config, '') LIKE @Config)`,
        'Config',
        sql.NVarChar(150),
        `%${config}%`
      );
    }
    if (keyword) {
      const vcmCond = hasVcmIdCol ? " OR ISNULL(l.VCM_ID, '') LIKE @Keyword" : '';
      addCommon(
        `(ISNULL(pr.RefNo, '') LIKE @Keyword OR ISNULL(pr.RequesterName, '') LIKE @Keyword OR EXISTS (SELECT 1 FROM dbo.PickingRequestLines l WHERE l.PickingRequestID = pr.PickingRequestID AND (ISNULL(l.Barcode, '') LIKE @Keyword OR ISNULL(l.ModelName, '') LIKE @Keyword OR ISNULL(l.Config, '') LIKE @Keyword${vcmCond})))`,
        'Keyword',
        sql.NVarChar(160),
        `%${keyword}%`
      );
    }
    if (startDate) {
      addCommon('CAST(pr.CreatedAt AS DATE) >= @StartDate', 'StartDate', sql.Date, startDate);
    }
    if (endDate) {
      addCommon('CAST(pr.CreatedAt AS DATE) <= @EndDate', 'EndDate', sql.Date, endDate);
    }

    const summaryWhereSql = commonClauses.join(' AND ');
    const fullClauses = [...commonClauses];
    if (filterStatus) {
      baseReq.input('Status', sql.VarChar(30), filterStatus);
      fullClauses.push('UPPER(ISNULL(pr.Status, \'\')) = @Status');
    }
    const whereSql = fullClauses.join(' AND ');

    const [countRes, summaryRes] = await Promise.all([
      baseReq.query(`
        SELECT COUNT(*) AS TotalRows
        FROM dbo.PickingRequests pr
        WHERE ${whereSql};
      `),
      summaryReq.query(`
        SELECT
          COUNT(*) AS Total,
          SUM(CASE WHEN UPPER(ISNULL(pr.Status, '')) = 'PENDING' THEN 1 ELSE 0 END) AS Pending,
          SUM(CASE WHEN UPPER(ISNULL(pr.Status, '')) = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS InProgress,
          SUM(CASE WHEN UPPER(ISNULL(pr.Status, '')) IN ('DELIVERED', 'COMPLETED') THEN 1 ELSE 0 END) AS Delivered
        FROM dbo.PickingRequests pr
        WHERE ${summaryWhereSql};
      `),
    ]);

    const totalRows = Number(countRes.recordset?.[0]?.TotalRows || 0);
    const sumRow = summaryRes.recordset?.[0] || {};
    const summary = {
      total: Number(sumRow.Total || 0),
      pending: Number(sumRow.Pending || 0),
      inProgress: Number(sumRow.InProgress || 0),
      delivered: Number(sumRow.Delivered || 0),
    };

    const listReq = pool.request();
    for (const key of Object.keys(baseReq.parameters)) {
      const p = baseReq.parameters[key];
      listReq.input(p.name, p.type, p.value);
    }
    listReq.input('Offset', sql.Int, offset);
    listReq.input('Limit', sql.Int, limit);

    const headersRes = await listReq.query(`
      SELECT
        pr.PickingRequestID, pr.RefNo, pr.RequesterName, pr.RequiredDate, pr.SampleType,
        pr.Remark, pr.Status, pr.ConfirmedQty, pr.CreatedAt, pr.ConfirmedAt
      FROM dbo.PickingRequests pr
      WHERE ${whereSql}
      ORDER BY pr.CreatedAt DESC, pr.PickingRequestID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
    `);

    const headers = headersRes.recordset || [];
    if (headers.length === 0) {
      return res.json({
        success: true,
        data: [],
        pagination: { currentPage: page, limit, totalRows },
        summary,
      });
    }

    const ids = headers.map((h) => toPositiveIntOrNull(h.PickingRequestID)).filter(Boolean);
    const vcmIdSelect = hasVcmIdCol ? 'prl.VCM_ID, ' : '';

    const linesRes = await pool.request().query(`
      SELECT
        prl.PickingLineID, prl.PickingRequestID, prl.MaterialID, prl.BuildID,
        prl.Quantity, prl.ConfirmedQty, prl.SampleType, prl.ModelName,
        prl.ModelName AS Model,
        ${vcmIdSelect}prl.Barcode, prl.Config, prl.LotCode, prl.LineOrder,
        m.MaterialName, b.BuildCode
      FROM dbo.PickingRequestLines prl
      LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
      LEFT JOIN dbo.Builds b ON b.BuildID = prl.BuildID
      WHERE prl.PickingRequestID IN (${ids.join(',')})
      ORDER BY prl.LineOrder ASC, prl.PickingLineID ASC;
    `);

    const barcodes = (linesRes.recordset || [])
      .map((l) => l.Barcode)
      .filter((b) => b && String(b).trim() !== '');
    if (barcodes.length > 0) {
      const issueRes = await pool.request()
        .input('Barcodes', sql.NVarChar(sql.MAX), barcodes.join(','))
        .query(`
          SELECT Barcode, VCM_ID, Model
          FROM dbo.issues
          WHERE Barcode IN (SELECT value FROM STRING_SPLIT(@Barcodes, ','));
        `);
      const issueByBarcode = new Map();
      for (const row of issueRes.recordset || []) {
        issueByBarcode.set(String(row.Barcode).trim(), row);
      }
      for (const line of linesRes.recordset || []) {
        const issue = issueByBarcode.get(String(line.Barcode || '').trim());
        if (issue) {
          if (!line.VCM_ID && issue.VCM_ID) line.VCM_ID = issue.VCM_ID;
          if (!line.ModelName && issue.Model) line.ModelName = issue.Model;
          if (!line.Model && issue.Model) line.Model = issue.Model;
        }
      }
    }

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
        Model: l.ModelName,
        VCM_ID: l.VCM_ID || null,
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
      summary,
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

    const prLineCols = await getTableColumns(pool, 'PickingRequestLines');
    const hasVcmIdCol = prLineCols.has('VCM_ID');
    const vcmIdSelect = hasVcmIdCol ? 'prl.VCM_ID, ' : '';

    const linesRes = await pool
      .request()
      .input('ID', sql.Int, id)
      .query(`
        SELECT prl.*,
          prl.ModelName AS Model,
          ${vcmIdSelect}m.MaterialName, b.BuildCode
        FROM dbo.PickingRequestLines prl
        LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
        LEFT JOIN dbo.Builds b ON b.BuildID = prl.BuildID
        WHERE prl.PickingRequestID = @ID
        ORDER BY prl.LineOrder ASC, prl.PickingLineID ASC;
      `);

    const barcodes = (linesRes.recordset || [])
      .map((l) => l.Barcode)
      .filter((b) => b && String(b).trim() !== '');
    if (barcodes.length > 0) {
      const issueRes = await pool.request()
        .input('Barcodes', sql.NVarChar(sql.MAX), barcodes.join(','))
        .query(`
          SELECT Barcode, VCM_ID, Model
          FROM dbo.issues
          WHERE Barcode IN (SELECT value FROM STRING_SPLIT(@Barcodes, ','));
        `);
      const issueByBarcode = new Map();
      for (const row of issueRes.recordset || []) {
        issueByBarcode.set(String(row.Barcode).trim(), row);
      }
      for (const line of linesRes.recordset || []) {
        const issue = issueByBarcode.get(String(line.Barcode || '').trim());
        if (issue) {
          if (!line.VCM_ID && issue.VCM_ID) line.VCM_ID = issue.VCM_ID;
          if (!line.ModelName && issue.Model) line.ModelName = issue.Model;
          if (!line.Model && issue.Model) line.Model = issue.Model;
        }
      }
    }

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
    const rawNextStatus = String(body.status ?? body.Status ?? 'IN_PROGRESS')
      .trim()
      .toUpperCase();
    const nextStatus = rawNextStatus === 'CONFIRMED' ? 'IN_PROGRESS' : rawNextStatus;
    const rawConfirmedQty = body.confirmedQty ?? body.ConfirmedQty;
    const actorId = resolveActorId(req, body);

    if (!['IN_PROGRESS', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED'].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Trạng thái cập nhật không hợp lệ',
      });
    }

    await transaction.begin();

    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WITH (UPDLOCK, HOLDLOCK) WHERE PickingRequestID = @ID');

    if (!headerRes.recordset || headerRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const order = headerRes.recordset[0];
    if (!canTransition(order.Status, nextStatus)) {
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


    if (nextStatus === 'CANCELLED' || nextStatus === 'REJECTED') {
      const rejectReason = String(body.rejectReason ?? body.reason ?? '').trim();
      const updatedRemark = rejectReason
        ? [order.Remark, `[${nextStatus}] ${rejectReason}`].filter(Boolean).join(' | ').slice(0, 500)
        : order.Remark;

      await new sql.Request(transaction)
        .input('ID', sql.Int, id)
        .input('Status', sql.VarChar(30), nextStatus)
        .input('ConfirmedBy', sql.Int, employeeId)
        .input('Remark', sql.NVarChar(500), updatedRemark)
        .query(`
          UPDATE dbo.PickingRequests
          SET Status = @Status,
              ConfirmedBy = @ConfirmedBy,
              Remark = @Remark,
              UpdatedAt = SYSUTCDATETIME()
          WHERE PickingRequestID = @ID;
        `);

      // Tu choi / Huy: TUYET DOI KHONG day du lieu sang dbo.issues hay lab-view
      await transaction.commit();

      const rejectActorName = req.user?.full_name || req.user?.fullName || req.user?.email || 'Warehouse Staff';
      await createNotificationsSafe(pool, order.CreatedBy, {
        senderUserId: actorId,
        type: NOTIFICATION_TYPES.LAB_WAREHOUSE_REJECTED,
        referenceType: REFERENCE_TYPES.LAB_PICKING,
        referenceId: id,
        title: `Kho từ chối phiếu mẫu Lab #${order.RefNo}`,
        message: `Kho (${rejectActorName}) đã từ chối phiếu #${order.RefNo}.${rejectReason ? ` Lý do: ${rejectReason}.` : ''}`,
      });

      return res.json({
        success: true,
        message: nextStatus === 'REJECTED' ? 'Đã từ chối phiếu yêu cầu mẫu Lab' : 'Đã hủy phiếu yêu cầu mẫu Lab',
        data: { id, refNo: order.RefNo, status: nextStatus, confirmedQty: 0 },
      });
    }

    const inputLines = Array.isArray(body.Lines) ? body.Lines : [];
    const { result, total: finalConfirmedQty } = confirmedLines(lines, inputLines, order.Status, rawConfirmedQty);
    const syncedLines = [];
    for (const line of result) {
      const lineQty = line.ConfirmedQty;
      await new sql.Request(transaction)
        .input('LineID', sql.Int, line.PickingLineID)
        .input('ConfirmedQty', sql.Decimal(18, 4), lineQty)
        .query(`
          UPDATE dbo.PickingRequestLines
          SET ConfirmedQty = @ConfirmedQty
          WHERE PickingLineID = @LineID;
        `);

      if (!lineQty) continue;
      syncedLines.push({
        ...line,
        ConfirmedQty: lineQty,
        Sample_Type: line.SampleType ?? order.SampleType ?? null,
        Model: line.Model ?? line.ModelName ?? line.modelName ?? line.model ?? line.MaterialName ?? null,
        Barcode: line.Barcode ?? line.barcode ?? null,
        VCM_ID: line.VCM_ID ?? line.VcmID ?? line.vcmId ?? line.VCMID ?? null,
        Config: line.Config ?? line.config ?? null,
        Process_Stage: 'LAB_PICKING',
        Received_Date: order.RequiredDate ? String(order.RequiredDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
        Receiver: order.RequesterName ?? null,
        DRI_FA: order.RequesterName ?? null,
        Analysis_Status: 'PENDING',
        Note: order.Remark ?? null,
      });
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
      .input('ConfirmedQty', sql.Decimal(18, 4), finalConfirmedQty)
      .input('ConfirmedBy', sql.Int, employeeId)
      .query(`
        UPDATE dbo.PickingRequests
        SET ${updateFields.join(', ')}
        WHERE PickingRequestID = @ID;
      `);

    const labTxType =
      nextStatus === 'DELIVERED' ? 'LAB_DELIVERED' : 'LAB_PICKING_CONFIRMED';

    if (nextStatus !== 'COMPLETED') {
      await insertLabInventoryTransactions(
        transaction,
        syncedLines.map((line) => ({
          TransactionType: labTxType,
          ReferenceNo: order.RefNo,
          Barcode: line.Barcode,
          VCM_ID: line.VCM_ID,
          SampleType: line.Sample_Type ?? line.SampleType ?? order.SampleType,
          ModelName: line.Model ?? line.ModelName ?? line.MaterialName,
          Config: line.Config,
          Quantity: line.Quantity ?? 1,
          ConfirmedQty: line.ConfirmedQty ?? line.Quantity ?? 1,
          AnalysisStatus: nextStatus === 'DELIVERED' ? 'IN_PROGRESS' : 'PENDING',
          RequesterName: order.RequesterName,
          ReceiverName: order.RequesterName,
          EmployeeID: employeeId,
          CreatedBy: employeeId,
          Note: order.Remark || null,
        }))
      );
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const isLeftoverOrder = isLeftoverRef(order.RefNo);
    const areaLabel = isLeftoverOrder ? 'LeftOver' : 'Lab';
    let syncedIssueIds = [];
    // Chi dong bo sang dbo.issues khi Warehouse Staff da xac nhan & chua co AnalysisIssueId (chong trung lap khi bam dup)
    if (!order.AnalysisIssueId) {
      syncedIssueIds = await syncItemsToLab(
        transaction,
        syncedLines.map(line => ({ ...line, Quantity: line.ConfirmedQty })),
        {
          refNo: order.RefNo,
          sheetKind: isLeftoverOrder ? 'LEFTOVER' : 'LAB',
          requesterName: order.RequesterName,
          receivedDate: order.RequiredDate
            ? String(order.RequiredDate).slice(0, 10)
            : todayStr,
          deliveryDate: nextStatus === 'DELIVERED' ? todayStr : null,
          processStage:
            nextStatus === 'DELIVERED'
              ? (isLeftoverOrder ? 'LEFTOVER_DELIVERED' : 'LAB_DELIVERED')
              : nextStatus === 'COMPLETED'
                ? (isLeftoverOrder ? 'LEFTOVER_COMPLETED' : 'LAB_COMPLETED')
                : (isLeftoverOrder ? 'LEFTOVER_PICKING' : 'LAB_PICKING'),
        },
        employeeId
      );

      if (syncedIssueIds.length > 0) {
        await new sql.Request(transaction)
          .input('ID', sql.Int, id)
          .input('AnalysisIssueId', sql.BigInt, syncedIssueIds[0])
          .query(`
            UPDATE dbo.PickingRequests
            SET AnalysisIssueId = @AnalysisIssueId,
                UpdatedAt = SYSUTCDATETIME()
            WHERE PickingRequestID = @ID AND AnalysisIssueId IS NULL;
          `);
      }
    } else if (nextStatus === 'DELIVERED') {
      await new sql.Request(transaction)
        .input('IssueId', sql.BigInt, order.AnalysisIssueId)
        .input('DeliveryDate', sql.Date, todayStr)
        .query(`
          UPDATE dbo.issues
          SET Delivery_Date = COALESCE(Delivery_Date, @DeliveryDate),
              Process_Stage = N'LAB_DELIVERED',
              updated_at = SYSUTCDATETIME()
          WHERE issue_id = @IssueId;
        `);
    }

    await transaction.commit();

    const confirmActorName = req.user?.full_name || req.user?.fullName || req.user?.email || 'Warehouse Staff';
    await createNotificationsSafe(pool, order.CreatedBy, {
      senderUserId: actorId,
      type: NOTIFICATION_TYPES.LAB_WAREHOUSE_APPROVED,
      referenceType: REFERENCE_TYPES.LAB_PICKING,
      referenceId: id,
      title: `Kho đã xác nhận phiếu mẫu ${areaLabel} #${order.RefNo}`,
      message: `Kho (${confirmActorName}) đã duyệt và chuẩn bị xong mẫu ${areaLabel} cho phiếu #${order.RefNo}. Bạn có thể đến nhận ngay.`,
    });

    return res.json({
      success: true,
      message: `Đã xác nhận phiếu yêu cầu mẫu ${areaLabel} (${nextStatus}) và đồng bộ lên ${isLeftoverOrder ? 'Quản lý LeftOver' : 'Lab-View'}`,
      data: {
        id,
        PickingRequestID: id,
        refNo: order.RefNo,
        RefNo: order.RefNo,
        status: nextStatus,
        Status: nextStatus,
        confirmedQty: finalConfirmedQty,
        ConfirmedQty: finalConfirmedQty,
        analysisIssueId: order.AnalysisIssueId || syncedIssueIds[0] || null,
        syncedIssueIds,
      },
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {}
    console.error('Update picking request error:', err);
    return res.status(400).json({
      success: false,
      message: err.message || 'Lỗi khi xác nhận phiếu yêu cầu mẫu Lab',
    });
  }
}

/**
 * GET /api/warehouse/inventory-transactions
 * Lấy lịch sử giao dịch mẫu Lab từ bảng dbo.InventoryTransactions mới
 */
async function getInventoryTransactions(req, res) {
  try {
    const pool = await poolPromise;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const txCols = await getTableColumns(pool, 'InventoryTransactions');
    const hasConfirmedQtyCol = txCols.has('ConfirmedQty');

    const status = String(req.query.status || req.query.transactionType || '')
      .trim()
      .toUpperCase();
    const model = String(req.query.model || '').trim();
    const config = String(req.query.config || '').trim();
    const sampleType = String(req.query.sampleType || '').trim();
    const analysisStatus = String(req.query.analysisStatus || '').trim();
    const keyword = String(
      req.query.keyword || req.query.barcode || req.query.lotCode || ''
    ).trim();
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();

    const whereClauses = ['1 = 1'];
    const summaryWhereClauses = ['1 = 1'];
    const baseReq = pool.request();
    const summaryReq = pool.request();

    const addCommonFilter = (clause, paramName, paramType, paramValue) => {
      whereClauses.push(clause);
      summaryWhereClauses.push(clause);
      if (paramName) {
        baseReq.input(paramName, paramType, paramValue);
        summaryReq.input(paramName, paramType, paramValue);
      }
    };

    const rawModuleType = String(req.query.moduleType || '').trim().toUpperCase();
    if (rawModuleType === 'LEFTOVER' || rawModuleType === 'LO') {
      addCommonFilter("UPPER(ISNULL(t.ReferenceNo, '')) LIKE 'LO-%'");
    } else if (rawModuleType === 'LAB') {
      addCommonFilter("UPPER(ISNULL(t.ReferenceNo, '')) NOT LIKE 'LO-%'");
    }

    // Row-level security: Admin / WareHouse / PM xem toàn bộ; Engineer / User chỉ xem giao dịch của chính mình
    const actorUserId = toPositiveIntOrNull(req.user?.userId ?? req.user?.id ?? req.user?.user_id);
    let actorRoleId = Number(req.user?.roleId ?? req.user?.role_id ?? 0);
    let actorEmpCode = String(req.user?.employeeCode ?? req.user?.employee_code ?? '').trim();
    if (actorUserId) {
      try {
        const uRes = await pool.request()
          .input('ActorUid', sql.Int, actorUserId)
          .query('SELECT TOP 1 role_id, ISNULL(employee_code, \'\') AS employee_code FROM dbo.users WHERE user_id = @ActorUid');
        if (uRes.recordset && uRes.recordset.length > 0) {
          actorRoleId = Number(uRes.recordset[0].role_id || actorRoleId);
          actorEmpCode = String(uRes.recordset[0].employee_code || actorEmpCode).trim();
        }
      } catch (_) {
        // Fallback sang roleId từ JWT
      }
    }

    const canViewAllTx = [ROLES.ADMIN, ROLES.WAREHOUSE, ROLES.PM].includes(actorRoleId);
    if (!canViewAllTx) {
      if (!actorUserId) {
        return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      }
      baseReq.input('CurrentUserId', sql.Int, actorUserId);
      baseReq.input('CurrentEmpCode', sql.NVarChar(50), actorEmpCode || null);
      summaryReq.input('CurrentUserId', sql.Int, actorUserId);
      summaryReq.input('CurrentEmpCode', sql.NVarChar(50), actorEmpCode || null);
      const rlsClause = `(
        it.CreatedBy = @CurrentUserId
        OR it.EmployeeID = @CurrentUserId
        OR (@CurrentEmpCode IS NOT NULL AND UPPER(LTRIM(RTRIM(ISNULL(t.EmployeeCode, '')))) = UPPER(@CurrentEmpCode))
        OR EXISTS (
          SELECT 1 FROM dbo.PickingRequests pr
          WHERE pr.RefNo = t.ReferenceNo AND pr.CreatedBy = @CurrentUserId
        )
        OR EXISTS (
          SELECT 1 FROM dbo.NPI_MaterialRequests nr
          WHERE nr.DocNo = t.ReferenceNo AND nr.RequesterUserID = @CurrentUserId
        )
      )`;
      whereClauses.push(rlsClause);
      summaryWhereClauses.push(rlsClause);
    }

    if (status && status !== 'ALL') {
      if (status === 'IN_PROGRESS' || status === 'CONFIRMED') {
        whereClauses.push(
          "UPPER(t.TransactionType) IN ('IN_PROGRESS', 'CONFIRMED', 'LAB_PICKING_CONFIRMED')"
        );
      } else if (status === 'DELIVERED') {
        whereClauses.push("UPPER(t.TransactionType) IN ('DELIVERED', 'LAB_DELIVERED')");
      } else if (status === 'PENDING') {
        whereClauses.push("UPPER(t.TransactionType) IN ('PENDING', 'LAB_PICKING')");
      } else {
        baseReq.input('Status', sql.VarChar(50), status);
        whereClauses.push('UPPER(t.TransactionType) = @Status');
      }
    }

    if (model) {
      addCommonFilter("ISNULL(t.Model, '') LIKE @Model", 'Model', sql.NVarChar(150), `%${model}%`);
    }

    if (config) {
      addCommonFilter("ISNULL(t.Config, '') LIKE @Config", 'Config', sql.NVarChar(150), `%${config}%`);
    }

    if (sampleType) {
      addCommonFilter('t.SampleType = @SampleType', 'SampleType', sql.NVarChar(100), sampleType);
    }

    if (analysisStatus) {
      addCommonFilter(
        "UPPER(ISNULL(t.AnalysisStatus, '')) = UPPER(@AnalysisStatus)",
        'AnalysisStatus',
        sql.NVarChar(50),
        analysisStatus
      );
    }

    const lotRecordId = toPositiveIntOrNull(req.query.lotRecordId ?? req.query.LotRecordId);
    const trace = String(req.query.trace || '').trim();
    if (trace.length > 160 || (req.query.lotRecordId != null && !lotRecordId)) {
      return res.status(400).json({ success: false, message: 'Mã truy vết không hợp lệ.' });
    }
    if (trace) {
      addCommonFilter(
        '(t.Barcode = @Trace OR t.VcmId = @Trace OR t.LotId = @Trace OR t.ReferenceNo = @Trace)',
        'Trace', sql.NVarChar(160), trace
      );
    }
    if (lotRecordId) {
      addCommonFilter('t.LotRecordId = @LotRecordId', 'LotRecordId', sql.BigInt, lotRecordId);
    }

    if (keyword) {
      addCommonFilter(
        `(
          ISNULL(t.ReferenceNo, '') LIKE @Keyword
          OR ISNULL(t.Barcode, '') LIKE @Keyword
          OR ISNULL(t.VcmId, '') LIKE @Keyword
          OR ISNULL(t.Model, '') LIKE @Keyword
          OR ISNULL(t.Material, '') LIKE @Keyword
          OR ISNULL(t.LotId, '') LIKE @Keyword
          OR ISNULL(t.Config, '') LIKE @Keyword
          OR ISNULL(t.DRI, '') LIKE @Keyword
          OR ISNULL(t.RequesterName, '') LIKE @Keyword
        )`,
        'Keyword',
        sql.NVarChar(160),
        `%${keyword}%`
      );
    }

    if (startDate) {
      addCommonFilter('t.TransactionDate >= @StartDate', 'StartDate', sql.Date, startDate);
    }

    if (endDate) {
      addCommonFilter('t.TransactionDate < DATEADD(day, 1, @EndDate)', 'EndDate', sql.Date, endDate);
    }

    const whereSql = whereClauses.join(' AND ');
    const summaryWhereSql = summaryWhereClauses.join(' AND ');

    const [countRes, summaryRes] = await Promise.all([
      baseReq.query(`
        SELECT COUNT(*) AS TotalRows
        FROM dbo.vw_Web_TransactionHistory t
        LEFT JOIN dbo.InventoryTransactions it ON it.TransactionID = t.TransactionID
        WHERE ${whereSql};
      `),
      summaryReq.query(`
        SELECT
          COUNT(*) AS Total,
          SUM(CASE WHEN UPPER(ISNULL(t.TransactionType, '')) IN ('PENDING', 'LAB_PICKING') THEN 1 ELSE 0 END) AS Pending,
          SUM(CASE WHEN UPPER(ISNULL(t.TransactionType, '')) IN ('IN_PROGRESS', 'CONFIRMED', 'LAB_PICKING_CONFIRMED') THEN 1 ELSE 0 END) AS InProgress,
          SUM(CASE WHEN UPPER(ISNULL(t.TransactionType, '')) IN ('DELIVERED', 'LAB_DELIVERED') THEN 1 ELSE 0 END) AS Delivered
        FROM dbo.vw_Web_TransactionHistory t
        LEFT JOIN dbo.InventoryTransactions it ON it.TransactionID = t.TransactionID
        WHERE ${summaryWhereSql};
      `),
    ]);
    const totalRows = Number(countRes.recordset?.[0]?.TotalRows || 0);
    const sumRow = summaryRes.recordset?.[0] || {};
    const summary = {
      total: Number(sumRow.Total || 0),
      pending: Number(sumRow.Pending || 0),
      inProgress: Number(sumRow.InProgress || 0),
      delivered: Number(sumRow.Delivered || 0),
    };

    const listReq = pool.request();
    for (const key of Object.keys(baseReq.parameters)) {
      const p = baseReq.parameters[key];
      listReq.input(p.name, p.type, p.value);
    }
    listReq.input('Offset', sql.Int, offset);
    listReq.input('Limit', sql.Int, limit);

    const dataRes = await listReq.query(`
      SELECT
        t.TransactionID,
        ${trace || lotRecordId ? '(SELECT MAX(n.RequestID) FROM dbo.NPI_MaterialRequests n WHERE n.DocNo = t.ReferenceNo) AS NpiRequestID,' : ''}
        t.LotRecordId,
        t.TransactionType,
        t.ReferenceNo,
        t.ExportSeq,
        t.Barcode,
        t.VcmId AS VCM_ID,
        t.SampleType,
        t.Model AS ModelName,
        t.Build,
        t.Material,
        t.LotId,
        t.Config,
        t.Quantity,
        COALESCE(
          t.ConfirmedQty,
          CASE
            WHEN UPPER(ISNULL(t.TransactionType, '')) IN (
              'IN_PROGRESS', 'CONFIRMED', 'LAB_PICKING_CONFIRMED',
              'DELIVERED', 'LAB_DELIVERED', 'COMPLETED',
              'LAB_INBOUND', 'LAB_RETURN'
            ) THEN ISNULL(t.Quantity, 1)
            ELSE 0
          END
        ) AS ConfirmedQty,
        t.AnalysisStatus,
        t.DRI,
        t.RequesterName,
        t.ReceiverName,
        t.EmployeeCode,
        t.Note,
        t.TransactionDate,
        t.CreatedByName,
        t.CreatedAt
      FROM dbo.vw_Web_TransactionHistory t
      LEFT JOIN dbo.InventoryTransactions it ON it.TransactionID = t.TransactionID
      WHERE ${whereSql}
      ORDER BY t.TransactionDate DESC, t.TransactionID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
    `);

    const rows = (dataRes.recordset || []).map((r) => {
      const reqQty = Number(r.Quantity ?? 0);
      const confQty = Number(r.ConfirmedQty ?? 0);
      return {
        ...r,
        id: r.TransactionID,
        transactionType: r.TransactionType,
        refNo: r.ReferenceNo,
        referenceNo: r.ReferenceNo,
        barcode: r.Barcode,
        vcmId: r.VCM_ID,
        sampleType: r.SampleType,
        modelName: r.ModelName,
        config: r.Config,
        quantity: reqQty,
        confirmedQty: confQty,
        ConfirmedQty: confQty,
        analysisStatus: r.AnalysisStatus,
        requesterName: r.RequesterName,
        receiverName: r.ReceiverName,
        note: r.Note,
        transactionDate: r.TransactionDate,
      };
    });

    return res.json(buildPaginatedResponse(rows, { page, pageSize: limit, totalItems: totalRows }, { summary }));
  } catch (err) {
    console.error('Get inventory transactions error:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi khi tải lịch sử giao dịch mẫu Lab: ' + err.message,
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

    await transaction.begin();
    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WITH (UPDLOCK, HOLDLOCK) WHERE PickingRequestID = @ID');

    if (!headerRes.recordset || headerRes.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const order = headerRes.recordset[0];
    if (!canTransition(order.Status, 'DELIVERED')) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Chỉ có thể bàn giao mẫu khi phiếu ở trạng thái PENDING hoặc IN_PROGRESS (hiện tại: ${order.Status})`,
      });
    }

    const deliverLinesRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query(`
        SELECT prl.*, m.MaterialName
        FROM dbo.PickingRequestLines prl
        LEFT JOIN dbo.Materials m ON m.MaterialID = prl.MaterialID
        WHERE prl.PickingRequestID = @ID;
      `);

    const { result, total } = confirmedLines(deliverLinesRes.recordset || [], [], order.Status);
    const deliverLines = result.filter(line => line.ConfirmedQty > 0);
    await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('Total', sql.Decimal(18, 4), total)
      .input('Employee', sql.Int, employeeId)
      .query(`
        UPDATE dbo.PickingRequestLines SET ConfirmedQty = Quantity
        WHERE PickingRequestID = @ID AND EXISTS (
          SELECT 1 FROM dbo.PickingRequests WHERE PickingRequestID = @ID AND Status = 'PENDING'
        );
        UPDATE dbo.PickingRequests
        SET Status = 'DELIVERED', ConfirmedQty = @Total,
            ConfirmedBy = COALESCE(ConfirmedBy, @Employee), DeliveredBy = @Employee,
            ConfirmedAt = COALESCE(ConfirmedAt, SYSUTCDATETIME()),
            DeliveredAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME()
        WHERE PickingRequestID = @ID;
      `);

    await insertLabInventoryTransactions(
      transaction,
      deliverLines.map((l) => {
        const reqQty = Number(l.Quantity ?? 1);
        const pickedQty = l.ConfirmedQty;
        return {
          TransactionType: 'LAB_DELIVERED',
          ReferenceNo: order.RefNo,
          Barcode: l.Barcode,
          VCM_ID: l.VCM_ID,
          SampleType: l.SampleType ?? order.SampleType ?? null,
          ModelName: l.ModelName ?? l.MaterialName ?? null,
          Config: l.Config ?? null,
          Quantity: reqQty,
          ConfirmedQty: pickedQty,
          AnalysisStatus: 'IN_PROGRESS',
          RequesterName: order.RequesterName,
          ReceiverName: order.RequesterName,
          EmployeeID: employeeId,
          CreatedBy: employeeId,
          Note: order.Remark || null,
        };
      })
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const isLeftoverOrder = isLeftoverRef(order.RefNo);
    const areaLabel = isLeftoverOrder ? 'LeftOver' : 'Lab';
    let syncedIssueIds = [];
    if (!order.AnalysisIssueId) {
      syncedIssueIds = await syncItemsToLab(
        transaction,
        deliverLines.map((l) => ({
          ...l,
          Quantity: l.ConfirmedQty,
          Model: l.ModelName ?? l.MaterialName ?? null,
          Sample_Type: l.SampleType ?? order.SampleType ?? null,
        })),
        {
          refNo: order.RefNo,
          sheetKind: isLeftoverOrder ? 'LEFTOVER' : 'LAB',
          requesterName: order.RequesterName,
          receivedDate: order.RequiredDate ? String(order.RequiredDate).slice(0, 10) : todayStr,
          deliveryDate: todayStr,
          processStage: isLeftoverOrder ? 'LEFTOVER_DELIVERED' : 'LAB_DELIVERED',
        },
        employeeId
      );

      if (syncedIssueIds.length > 0) {
        await new sql.Request(transaction)
          .input('ID', sql.Int, id)
          .input('AnalysisIssueId', sql.BigInt, syncedIssueIds[0])
          .query(`
            UPDATE dbo.PickingRequests
            SET AnalysisIssueId = @AnalysisIssueId,
                UpdatedAt = SYSUTCDATETIME()
            WHERE PickingRequestID = @ID AND AnalysisIssueId IS NULL;
          `);
      }
    } else {
      await new sql.Request(transaction)
        .input('IssueId', sql.BigInt, order.AnalysisIssueId)
        .input('DeliveryDate', sql.Date, todayStr)
        .query(`
          UPDATE dbo.issues
          SET Delivery_Date = COALESCE(Delivery_Date, @DeliveryDate),
              Process_Stage = N'LAB_DELIVERED',
              updated_at = SYSUTCDATETIME()
          WHERE issue_id = @IssueId;
        `);
    }

    await transaction.commit();

    const deliverActorName = req.user?.full_name || req.user?.fullName || req.user?.email || 'Warehouse Staff';
    await createNotificationsSafe(pool, order.CreatedBy, {
      senderUserId: actorId,
      type: NOTIFICATION_TYPES.LAB_WAREHOUSE_APPROVED,
      referenceType: REFERENCE_TYPES.LAB_PICKING,
      referenceId: id,
      title: `Đã bàn giao mẫu ${areaLabel} #${order.RefNo}`,
      message: `Kho (${deliverActorName}) đã hoàn tất bàn giao mẫu ${areaLabel} cho phiếu #${order.RefNo}. Bạn có thể nhận mẫu ngay.`,
    });

    return res.json({
      success: true,
      message: `Đã bàn giao mẫu sang ${areaLabel}`,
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
    const employeeId = await resolveFallbackEmployeeId(transaction, actorId);

    const headerRes = await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .query('SELECT * FROM dbo.PickingRequests WITH (UPDLOCK, HOLDLOCK) WHERE PickingRequestID = @ID');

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
        SELECT TOP 1 PickingLineID, Barcode, ModelName, SampleType, Config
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
    const labPayload = buildLabRowPayload(
      {
        ...body,
        Barcode,
        Model: Model || line.ModelName || null,
        Sample_Type: Sample_Type || line.SampleType || null,
        Received_Date: Received_Date ? String(Received_Date).slice(0, 10) : null,
        Analysis_Status: Analysis_Status || 'PENDING',
        Failure_Type: Failure_Type || null,
        DRI_FA: DRI_FA || null,
        Note: Note || null,
      },
      {
        refNo: order.RefNo,
        requesterName: order.RequesterName,
        processStage: 'LAB_ANALYSIS',
      }
    );

    const issueId = await upsertLabSampleRecord(transaction, labPayload, employeeId);
    const resolvedAnalysisStatus = labPayload.Analysis_Status || 'PENDING';

    await new sql.Request(transaction)
      .input('ID', sql.Int, id)
      .input('AnalysisIssueId', sql.BigInt, issueId)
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
  insertLabInventoryTransactions,
  createPickingRequest,
  getPickingRequests,
  getPickingRequestById,
  updatePickingRequest,
  getInventoryTransactions,
  deliverPickingRequest,
  createLabAnalysis,
};