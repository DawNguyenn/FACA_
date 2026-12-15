const { listPage, pendingScope } = require('../services/npiList');
const sql = require('mssql');
const {
  ROLES,
  isAdmin,
  canApproveMaterialRequest,
  canEditWarehouseLab,
} = require('../utils/roles');
const { generateNpiIssuanceExcel } = require('../services/npiExcelExportService');
const {
  NOTIFICATION_TYPES,
  REFERENCE_TYPES,
  getUserIdsByRoles,
  createNotificationsSafe,
} = require('../services/notificationService');

const getPool = (req) => req.app.get('dbPool') || global.dbPool;

// Loại bỏ email nếu bị dính liền hoặc đứng trước tên (VD: "admin@gmail.comDaw (Nguyen Huu Dat)" -> "Daw (Nguyen Huu Dat)")
const stripEmailPrefix = (val) => {
  if (!val) return '';
  let str = String(val).trim();
  str = str.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '').trim();
  str = str.replace(/^[-–—|:/,\s]+/, '').trim();
  return str;
};

const getActor = (req) => {
  const u = req.user || {};
  const rawCandidate = u.full_name ?? u.fullName ?? u.FullName ?? u.username ?? '';
  const cleanedName = stripEmailPrefix(rawCandidate);

  return {
    userId: u.user_id ?? u.userId ?? u.UserId ?? u.id,
    name: cleanedName || (u.username ? stripEmailPrefix(u.username) : '') || 'Unknown User',
    email: u.email || '',
    roleId: Number(u.role_id ?? u.roleId ?? u.RoleId ?? 0),
    roleName: String(u.role_name ?? u.roleName ?? u.RoleName ?? u.role ?? '').toUpperCase(),
  };
};

// Tra cứu full_name từ dbo.users nếu thiếu hoặc bị dính email
const resolveActorFullName = async (pool, actor) => {
  if (actor.name && actor.name !== 'Unknown User') {
    return actor.name;
  }
  try {
    const reqDb = pool.request();
    let query = '';
    if (actor.userId) {
      reqDb.input('UserId', sql.Int, Number(actor.userId));
      query = 'SELECT TOP 1 full_name FROM dbo.users WHERE user_id = @UserId';
    } else if (actor.email) {
      reqDb.input('Email', sql.VarChar(150), actor.email.trim());
      query = 'SELECT TOP 1 full_name FROM dbo.users WHERE LOWER(email) = LOWER(@Email)';
    }
    if (!query) return actor.name;

    const res = await reqDb.query(query);
    const cleanedDbName = stripEmailPrefix(res.recordset?.[0]?.full_name || '');
    return cleanedDbName || actor.name;
  } catch {
    return actor.name;
  }
};

// Luôn tra cứu role_id + employee_code mới nhất từ dbo.users để tránh JWT cũ làm sai phân quyền
const resolveLiveActor = async (pool, req) => {
  const actor = getActor(req);
  const uid = Number(actor.userId);
  if (!Number.isInteger(uid) || uid <= 0) return actor;
  try {
    const rs = await pool
      .request()
      .input('Uid', sql.Int, uid)
      .query(`
        SELECT TOP 1
          u.user_id,
          u.role_id,
          ISNULL(r.role_name, '') AS role_name,
          ISNULL(u.employee_code, '') AS employee_code,
          ISNULL(u.full_name, '') AS full_name,
          ISNULL(u.email, '') AS email
        FROM dbo.users u
        LEFT JOIN dbo.roles r ON u.role_id = r.role_id
        WHERE u.user_id = @Uid
      `);
    const row = rs.recordset?.[0];
    if (row) {
      return {
        ...actor,
        userId: Number(row.user_id),
        roleId: Number(row.role_id || actor.roleId || 0),
        roleName: String(row.role_name || actor.roleName || '').toUpperCase(),
        employeeCode: String(row.employee_code || '').trim(),
        name: stripEmailPrefix(row.full_name) || actor.name,
        email: row.email || actor.email,
      };
    }
  } catch (_) {
    // Fallback sang actor từ JWT
  }
  return actor;
};

// Chuẩn hóa tên & thông tin phê duyệt PM / Warehouse cho record trả về
const normalizeRequestRecord = (row) => {
  if (!row) return row;
  const reqName =
    stripEmailPrefix(row.UserFullName) ||
    stripEmailPrefix(row.RequesterName) ||
    '-';
  const pmName =
    stripEmailPrefix(row.PmUserFullName) ||
    stripEmailPrefix(row.PmConfirmedByName) ||
    '';
  const whName =
    stripEmailPrefix(row.WhUserFullName) ||
    stripEmailPrefix(row.WarehouseStaffName) ||
    '';

  const status = String(row.Status || '').toUpperCase();
  const pmStatus =
    status === 'REJECTED'
      ? 'REJECTED'
      : status === 'PENDING_WAREHOUSE' || status === 'COMPLETED'
        ? 'APPROVED'
        : 'PENDING';
  const warehouseStatus =
    status === 'COMPLETED'
      ? 'COMPLETED'
      : status === 'PENDING_WAREHOUSE'
        ? 'PENDING'
        : status === 'REJECTED'
          ? 'REJECTED'
          : 'WAITING_PM';

  const { UserFullName, PmUserFullName, WhUserFullName, ...cleanRow } = row;
  return {
    ...cleanRow,
    RequesterName: reqName,
    PmConfirmedByName: pmName,
    WarehouseStaffName: whName,
    PmStatus: pmStatus,
    PmApprovedBy: pmName || null,
    PmApprovedAt: row.PmConfirmedAt || null,
    PmNote: status === 'REJECTED' ? row.RejectReason || '' : '',
    WarehouseStatus: warehouseStatus,
    WarehouseApprovedBy: whName || null,
    WarehouseApprovedAt: row.WarehouseConfirmedAt || null,
    WarehouseNote:
      [row.RdOpConfirm ? `OP: ${row.RdOpConfirm}` : '', row.NpiLineConfirm ? `NPI: ${row.NpiLineConfirm}` : '']
        .filter(Boolean)
        .join(' · ') || '',
  };
};

const isPmUser = (actor) => canApproveMaterialRequest(actor);

const isWarehouseStaff = (actor) => canEditWarehouseLab(actor);

const generateDocNo = () => {
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `NPI-ISS-${ymd}-${rand}`;
};

const buildLogSnapshot = (lines) =>
  Array.isArray(lines)
    ? JSON.stringify(
        lines.map((l) => ({
          STT: l.STT,
          MaterialID: l.MaterialID,
          ModelName: l.ModelName || l.Model || null,
          MaterialDescription: l.MaterialDescription,
          ModelConfigName: l.ModelConfigName,
          LG_PartNo: l.LG_PartNo,
          Config: l.Config,
          LotID: l.LotID,
          Quantity: l.Quantity,
          Unit: l.Unit,
          IQC_Result: l.IQC_Result,
        }))
      )
    : null;

const logNPIAction = async (
  pool,
  requestId,
  actionType,
  stepName,
  actor,
  actorFullName,
  signatureText,
  snapshotJson,
  note,
  rejectReason
) => {
  const safeName = stripEmailPrefix(actorFullName) || actor.name;
  const safeSig = stripEmailPrefix(signatureText) || safeName || null;
  try {
    await pool
      .request()
      .input('RequestID', sql.Int, Number(requestId))
      .input('ActionType', sql.VarChar(30), actionType)
      .input('StepName', sql.VarChar(50), stepName)
      .input('ActorUserID', sql.Int, actor.userId ? Number(actor.userId) : null)
      .input('ActorName', sql.NVarChar(150), safeName)
      .input('ActorRole', sql.VarChar(50), actor.roleName || null)
      .input('SignatureText', sql.NVarChar(150), safeSig)
      .input('Note', sql.NVarChar(500), note || null)
      .input('RejectReason', sql.NVarChar(500), rejectReason || null)
      .input('SnapshotJson', sql.NVarChar(sql.MAX), snapshotJson || null)
      .query(`
        INSERT INTO dbo.NPI_MaterialRequestLogs
          (RequestID, ActionType, StepName, ActorUserID, ActorName, ActorRole, SignatureText, Note, RejectReason, SnapshotJson, CreatedAt)
        VALUES
          (@RequestID, @ActionType, @StepName, @ActorUserID, @ActorName, @ActorRole, @SignatureText, @Note, @RejectReason, @SnapshotJson, GETDATE());
      `);
  } catch (_) {}
};

// 0. Lấy danh sách PM & Admin làm R&D PM duyệt bước 1
exports.getPmUsers = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  try {
    const result = await pool
      .request()
      .input('AdminRoleId', sql.Int, ROLES.ADMIN)
      .input('PmRoleId', sql.Int, ROLES.PM)
      .query(`
        SELECT u.user_id, u.full_name, u.email, u.department, u.role_id, u.is_active, r.role_name
        FROM dbo.users u
        LEFT JOIN dbo.roles r ON u.role_id = r.role_id
        WHERE u.is_active = 1
          AND (u.role_id IN (@AdminRoleId, @PmRoleId) OR UPPER(LTRIM(RTRIM(r.role_name))) IN ('ADMIN', 'PM'));
      `);
    const adminList = (result.recordset || []).map((u) => ({
      user_id: u.user_id,
      full_name: stripEmailPrefix(u.full_name) || u.full_name || `User #${u.user_id}`,
      email: u.email || '',
      department: u.department || '',
      role_id: u.role_id,
      role_name: u.role_name || u.RoleName || u.role || '',
      is_active: Boolean(u.is_active ?? u.IsActive),
    }));
    return res.json({ success: true, data: adminList });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 1. [Bước 1 - Requester] Tạo phiếu & gửi xin xác nhận của PM
exports.createRequest = async (req, res) => {
  const pool = getPool(req);
  const actor = getActor(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  if (!actor.userId) {
    return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng' });
  }

  const { requestDate, assignedPmUserId, remark, lines } = req.body;
  if (!Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ success: false, message: 'Danh sách vật tư không được trống' });
  }
  if (!assignedPmUserId) {
    return res.status(400).json({ success: false, message: 'Vui lòng chọn R&D PM duyệt' });
  }

  for (let i = 0; i < lines.length; i++) {
    const qty = Number(lines[i].Quantity ?? lines[i].quantity);
    const desc = String(lines[i].MaterialDescription ?? lines[i].materialDescription ?? '').trim();
    const matId = lines[i].MaterialID ?? lines[i].materialId ?? null;
    if ((!matId && !desc) || Number.isNaN(qty) || qty <= 0) {
      return res.status(400).json({
        success: false,
        message: `Dòng STT ${i + 1} không hợp lệ: cần chọn/nhập vật liệu và số lượng > 0`,
      });
    }
  }

  const tx = new sql.Transaction(pool);
  try {
    const pmCheck = await pool
      .request()
      .input('UserId', sql.Int, Number(assignedPmUserId))
      .query(`
        SELECT u.user_id, u.is_active, u.role_id, r.role_name
        FROM dbo.users u
        LEFT JOIN dbo.roles r ON u.role_id = r.role_id
        WHERE u.user_id = @UserId;
      `);
    const pmUser = pmCheck.recordset[0];
    if (!pmUser || !(pmUser.is_active === 1 || pmUser.is_active === true) || !canApproveMaterialRequest(pmUser)) {
      return res.status(400).json({ success: false, message: 'Người duyệt PM phải là tài khoản PM hoặc Admin đang hoạt động' });
    }

    const requesterFullName = await resolveActorFullName(pool, actor);

    await tx.begin();
    const docNo = req.body.DocNo || req.body.docNo || generateDocNo();
    const reqDateVal = requestDate ? new Date(requestDate) : new Date();

    const headerResult = await new sql.Request(tx)
      .input('DocNo', sql.VarChar(50), docNo)
      .input('RequestDate', sql.Date, reqDateVal)
      .input('Status', sql.VarChar(30), 'PENDING_PM')
      .input('RequesterUserID', sql.Int, Number(actor.userId))
      .input('RequesterName', sql.NVarChar(150), requesterFullName)
      .input('AssignedPmUserID', sql.Int, Number(assignedPmUserId))
      .input('Remark', sql.NVarChar(500), remark ? String(remark).trim() : null)
      .query(`
        INSERT INTO dbo.NPI_MaterialRequests (
          DocNo, RequestDate, Status, RequesterUserID, RequesterName, AssignedPmUserID, Remark, CreatedAt, UpdatedAt
        )
        OUTPUT INSERTED.*
        VALUES (
          @DocNo, @RequestDate, @Status, @RequesterUserID, @RequesterName, @AssignedPmUserID, @Remark,
          GETDATE(), GETDATE()
        );
      `);

    const createdHeader = normalizeRequestRecord(headerResult.recordset[0]);
    const createdRequestId = createdHeader.RequestID;
    const insertedLines = [];

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const mbomIdVal = l.MbomId || l.mbomId ? Number(l.MbomId ?? l.mbomId) : null;
      let resolvedModelName = (l.ModelName ?? l.modelName ?? l.Model ?? l.model ?? '').trim() || null;

      // Fallback tu dong lay ModelName tu dbo.MbomConfigs neu client truyen MbomId ma chua co ModelName
      if (!resolvedModelName && mbomIdVal) {
        try {
          const mcRes = await new sql.Request(tx)
            .input('MbomId', sql.Int, mbomIdVal)
            .query('SELECT TOP 1 ModelName FROM dbo.MbomConfigs WHERE MbomId = @MbomId');
          const dbModel = mcRes.recordset?.[0]?.ModelName;
          if (dbModel && String(dbModel).trim()) {
            resolvedModelName = String(dbModel).trim();
          }
        } catch (_) {
          // Bo qua neu bang MbomConfigs chua co du lieu
        }
      }

      const lineData = {
        STT: i + 1,
        MbomId: mbomIdVal,
        MaterialID: l.MaterialID || l.materialId ? Number(l.MaterialID ?? l.materialId) : null,
        ModelName: resolvedModelName,
        ModelConfigName: (l.ModelConfigName ?? l.modelConfigName ?? '').trim() || null,
        MaterialDescription: (l.MaterialDescription ?? l.materialDescription ?? '').trim() || null,
        LG_PartNo: (l.LG_PartNo ?? l.lgPartNo ?? '').trim() || null,
        Config: (l.Config ?? l.config ?? '').trim() || null,
        LotID: (l.LotID ?? l.lotId ?? '').trim() || null,
        Quantity: Number(l.Quantity ?? l.quantity),
        Unit: (l.Unit ?? l.unit ?? 'EA').trim() || 'EA',
        IQC_Result: (l.IQC_Result ?? l.iqcResult ?? '').trim() || null,
      };
      insertedLines.push(lineData);

      await new sql.Request(tx)
        .input('RequestID', sql.Int, createdRequestId)
        .input('MbomId', sql.Int, lineData.MbomId)
        .input('STT', sql.Int, lineData.STT)
        .input('MaterialID', sql.Int, lineData.MaterialID)
        .input('ModelName', sql.NVarChar(100), lineData.ModelName)
        .input('ModelConfigName', sql.NVarChar(150), lineData.ModelConfigName)
        .input('MaterialDescription', sql.NVarChar(255), lineData.MaterialDescription)
        .input('LG_PartNo', sql.VarChar(100), lineData.LG_PartNo)
        .input('Config', sql.VarChar(100), lineData.Config)
        .input('LotID', sql.VarChar(100), lineData.LotID)
        .input('Quantity', sql.Decimal(18, 4), lineData.Quantity)
        .input('Unit', sql.VarChar(20), lineData.Unit)
        .input('IQC_Result', sql.VarChar(30), lineData.IQC_Result)
        .query(`
          INSERT INTO dbo.NPI_MaterialRequestLines (
            RequestID, MbomId, STT, MaterialID, ModelName, ModelConfigName, MaterialDescription,
            LG_PartNo, Config, LotID, Quantity, Unit, IQC_Result
          )
          VALUES (
            @RequestID, @MbomId, @STT, @MaterialID, @ModelName, @ModelConfigName, @MaterialDescription,
            @LG_PartNo, @Config, @LotID, @Quantity, @Unit, @IQC_Result
          );
        `);
    }

    await tx.commit();
    await logNPIAction(
      pool,
      createdRequestId,
      'CREATED',
      'CREATED',
      actor,
      requesterFullName,
      requesterFullName,
      buildLogSnapshot(insertedLines),
      'Phiếu cấp phát NPI đã được tạo',
      null
    );

    // Trigger thong bao cho PM phu trach (hoac toan bo PM) + Admin co quyen duyet NPI
    const adminRecipients = await getUserIdsByRoles(pool, [ROLES.ADMIN]);
    const pmRecipients = assignedPmUserId
      ? [Number(assignedPmUserId), ...adminRecipients]
      : await getUserIdsByRoles(pool, [ROLES.PM, ROLES.ADMIN]);
    await createNotificationsSafe(pool, pmRecipients, {
      senderUserId: actor.userId,
      type: NOTIFICATION_TYPES.MATERIAL_REQUEST_NEW,
      referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
      referenceId: createdRequestId,
      title: `Yêu cầu cấp liệu mới #${docNo}`,
      message: `${requesterFullName} vừa gửi yêu cầu cấp liệu #${docNo} đang chờ PM phê duyệt.`,
    });

    return res.status(201).json({
      success: true,
      message: 'Đã gửi phiếu cấp phát NPI tới R&D PM để xin xác nhận',
      data: createdHeader,
    });
  } catch (err) {
    try { await tx.rollback(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 2. Lấy danh sách phiếu (Row-level security: Admin / WareHouse / PM xem toàn bộ; Engineer / User chỉ xem phiếu của chính mình)
exports.listRequests = async (req, res) => {
  const pool = getPool(req);
  const { status, queue } = req.query;

  try {
    const actor = await resolveLiveActor(pool, req);
    const canViewAll = isAdmin(actor) || isWarehouseStaff(actor) || isPmUser(actor);
    const request = pool.request();
    const whereClauses = ['1=1'];

    if (status) {
      request.input('Status', sql.VarChar(30), status);
      whereClauses.push('r.Status = @Status');
    }

    if (!canViewAll) {
      // Bắt buộc lọc theo chính chủ với Engineer / User / QA... (không bao giờ trả phiếu của người khác)
      const currentUserId = Number(actor.userId);
      if (!Number.isInteger(currentUserId) || currentUserId <= 0) {
        return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
      }
      request.input('CurrentUserId', sql.Int, currentUserId);
      whereClauses.push('r.RequesterUserID = @CurrentUserId');
    } else if (queue === 'pm_pending') {
      whereClauses.push("r.Status = 'PENDING_PM'");
      if (!isAdmin(actor)) {
        request.input('UserId', sql.Int, Number(actor.userId));
        whereClauses.push('(r.AssignedPmUserID = @UserId OR r.AssignedPmUserID IS NULL)');
      }
    } else if (queue === 'wh_pending') {
      whereClauses.push("r.Status = 'PENDING_WAREHOUSE'");
    } else if (queue === 'mine') {
      request.input('UserId', sql.Int, Number(actor.userId));
      whereClauses.push('r.RequesterUserID = @UserId');
    }

    if (queue === 'dashboard') {
      request.input('DashboardUser', sql.Int, Number(actor.userId));
      whereClauses.push(pendingScope({
        admin: isAdmin(actor), pm: isPmUser(actor), warehouse: isWarehouseStaff(actor),
      }));
    }
    const response = await listPage(request, sql, req.query, whereClauses, normalizeRequestRecord);
    const cleaned = response.data;

    // Tối ưu chống N+1: hỗ trợ ?includeLines=1 để tải toàn bộ dòng vật tư trong 1 query duy nhất
    const includeLines = req.query.includeLines === '1' || req.query.includeLines === 'true';
    if (includeLines && cleaned.length > 0) {
      const ids = cleaned.map((r) => Number(r.RequestID)).filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length > 0) {
        const linesReq = pool.request();
        const placeholders = ids.map((id, idx) => {
          linesReq.input(`rid_${idx}`, sql.Int, id);
          return `@rid_${idx}`;
        });
        const linesRes = await linesReq.query(`
          SELECT
            l.*,
            COALESCE(NULLIF(LTRIM(RTRIM(l.ModelName)), N''), mc.ModelName) AS ResolvedModelName
          FROM dbo.NPI_MaterialRequestLines l
          LEFT JOIN dbo.MbomConfigs mc ON l.MbomId = mc.MbomId
          WHERE l.RequestID IN (${placeholders.join(', ')})
          ORDER BY l.RequestID DESC, l.STT ASC;
        `);

        const linesByReqId = new Map();
        for (const row of linesRes.recordset || []) {
          const { ResolvedModelName, ...rest } = row;
          const modelVal = ResolvedModelName || rest.ModelName || null;
          const normalized = { ...rest, ModelName: modelVal, Model: modelVal };
          const key = Number(row.RequestID);
          if (!linesByReqId.has(key)) linesByReqId.set(key, []);
          linesByReqId.get(key).push(normalized);
        }

        const withLines = cleaned.map((h) => ({
          ...h,
          lines: linesByReqId.get(Number(h.RequestID)) || [],
        }));
        return res.json({ ...response, data: withLines });
      }
    }

    return res.json(response);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 3. Lấy chi tiết 1 phiếu + danh sách dòng vật tư + nhật ký đối chiếu (Row-level security)
exports.getRequestById = async (req, res) => {
  const pool = getPool(req);
  const requestId = Number(req.params.id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ success: false, message: 'RequestID không hợp lệ' });
  }

  try {
    const actor = await resolveLiveActor(pool, req);
    const reqHeader = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query(`
        SELECT
          r.*,
          reqUser.full_name AS UserFullName,
          pmUser.full_name AS PmUserFullName,
          whUser.full_name AS WhUserFullName
        FROM dbo.NPI_MaterialRequests r
        LEFT JOIN dbo.users reqUser ON r.RequesterUserID = reqUser.user_id
        LEFT JOIN dbo.users pmUser ON r.PmConfirmedByUserID = pmUser.user_id
        LEFT JOIN dbo.users whUser ON r.WarehouseStaffUserID = whUser.user_id
        WHERE r.RequestID = @RequestID;
      `);

    if (reqHeader.recordset.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const headerRow = reqHeader.recordset[0];
    const canViewAll = isAdmin(actor) || isWarehouseStaff(actor) || isPmUser(actor);
    if (!canViewAll && Number(headerRow.RequesterUserID) !== Number(actor.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền xem chi tiết phiếu yêu cầu của chính mình.',
      });
    }

    const [reqLines, reqLogs] = await Promise.all([
      pool
        .request()
        .input('RequestID', sql.Int, requestId)
        .query(`
          SELECT
            l.*,
            COALESCE(NULLIF(LTRIM(RTRIM(l.ModelName)), N''), mc.ModelName) AS ResolvedModelName
          FROM dbo.NPI_MaterialRequestLines l
          LEFT JOIN dbo.MbomConfigs mc ON l.MbomId = mc.MbomId
          WHERE l.RequestID = @RequestID
          ORDER BY l.STT ASC;
        `),
      pool
        .request()
        .input('RequestID', sql.Int, requestId)
        .query(`
          SELECT LogID, RequestID, ActionType, StepName, ActorUserID, ActorName, ActorRole,
                 SignatureText, Note, RejectReason, CreatedAt
          FROM dbo.NPI_MaterialRequestLogs
          WHERE RequestID = @RequestID
          ORDER BY CreatedAt ASC, LogID ASC;
        `)
        .catch(() => ({ recordset: [] })),
    ]);

    const normalizedLines = (reqLines.recordset || []).map((row) => {
      const { ResolvedModelName, ...rest } = row;
      const modelVal = ResolvedModelName || rest.ModelName || null;
      return {
        ...rest,
        ModelName: modelVal,
        Model: modelVal,
      };
    });

    return res.json({
      success: true,
      data: {
        ...normalizeRequestRecord(headerRow),
        lines: normalizedLines,
        logs: reqLogs.recordset || [],
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 3b. GET /api/npi-requests/:id/logs — Nhật ký phê duyệt PM & Warehouse của phiếu (Row-level security)
exports.getRequestLogs = async (req, res) => {
  const pool = getPool(req);
  const requestId = Number(req.params.id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ success: false, message: 'RequestID không hợp lệ' });
  }

  try {
    const actor = await resolveLiveActor(pool, req);
    const headerRes = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query('SELECT RequestID, RequesterUserID FROM dbo.NPI_MaterialRequests WHERE RequestID = @RequestID');

    if (headerRes.recordset.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu yêu cầu' });
    }

    const canViewAll = isAdmin(actor) || isWarehouseStaff(actor) || isPmUser(actor);
    if (!canViewAll && Number(headerRes.recordset[0].RequesterUserID) !== Number(actor.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền xem lịch sử phiếu yêu cầu của chính mình.',
      });
    }

    const logsRes = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query(`
        SELECT LogID, RequestID, ActionType, StepName, ActorUserID, ActorName, ActorRole,
               SignatureText, Note, RejectReason, CreatedAt
        FROM dbo.NPI_MaterialRequestLogs
        WHERE RequestID = @RequestID
        ORDER BY CreatedAt ASC, LogID ASC;
      `);

    return res.json({
      success: true,
      data: logsRes.recordset || [],
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 4. [Bước 2 - R&D PM Confirm] Xác nhận hoặc từ chối phiếu
exports.pmConfirmRequest = async (req, res) => {
  const pool = getPool(req);
  const actor = getActor(req);
  const requestId = Number(req.params.id);
  const { action, rejectReason, pmSignature } = req.body;

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ success: false, message: 'RequestID không hợp lệ' });
  }
  if (!isPmUser(actor)) {
    return res.status(403).json({ success: false, message: 'Bạn không có quyền xác nhận ở bước R&D PM' });
  }
  if (!['APPROVE', 'REJECT'].includes(action)) {
    return res.status(400).json({ success: false, message: "Action phải là 'APPROVE' hoặc 'REJECT'" });
  }
  if (action === 'REJECT' && !(rejectReason || '').trim()) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do khi từ chối phiếu' });
  }

  try {
    const currentRes = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query('SELECT * FROM dbo.NPI_MaterialRequests WHERE RequestID = @RequestID');

    const current = currentRes.recordset[0];
    if (!current) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu' });
    }
    if (current.AssignedPmUserID != null && !isAdmin(actor) && Number(current.AssignedPmUserID) !== Number(actor.userId)) {
      return res.status(403).json({ success: false, message: 'Phiếu đã được phân công cho PM khác.' });
    }
    if (current.Status !== 'PENDING_PM') {
      return res.status(409).json({
        success: false,
        message: `Phiếu đang ở trạng thái '${current.Status}', không thể thực hiện bước PM Confirm`,
      });
    }

    const pmFullName = await resolveActorFullName(pool, actor);
    const cleanedSig = stripEmailPrefix(pmSignature);
    const signatureText = cleanedSig || pmFullName;
    const nextStatus = action === 'APPROVE' ? 'PENDING_WAREHOUSE' : 'REJECTED';

    const updated = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .input('Status', sql.VarChar(30), nextStatus)
      .input('PmConfirmedByUserID', sql.Int, Number(actor.userId))
      .input('PmConfirmedByName', sql.NVarChar(150), signatureText)
      .input('RejectReason', sql.NVarChar(500), action === 'REJECT' ? String(rejectReason).trim() : null)
      .query(`
        UPDATE dbo.NPI_MaterialRequests
        SET
          Status = @Status,
          PmConfirmedByUserID = @PmConfirmedByUserID,
          PmConfirmedByName = @PmConfirmedByName,
          PmConfirmedAt = GETDATE(),
          RejectReason = @RejectReason,
          UpdatedAt = GETDATE()
        OUTPUT INSERTED.*
        WHERE RequestID = @RequestID AND Status = 'PENDING_PM';
      `);
    if (!updated.recordset.length) {
      return res.status(409).json({ success: false, message: 'Phiếu đã được xử lý. Vui lòng tải lại.' });
    }

    const linesRes = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query('SELECT * FROM dbo.NPI_MaterialRequestLines WHERE RequestID = @RequestID ORDER BY STT ASC');

    await logNPIAction(
      pool,
      requestId,
      action === 'APPROVE' ? 'PM_APPROVED' : 'PM_REJECTED',
      'PM_CONFIRM',
      actor,
      pmFullName,
      signatureText,
      buildLogSnapshot(linesRes.recordset),
      action === 'APPROVE' ? `R&D PM ký xác nhận: ${signatureText}` : 'R&D PM từ chối phiếu',
      action === 'REJECT' ? String(rejectReason).trim() : null
    );

    // Trigger thong bao sau khi PM duyet / tu choi
    if (action === 'APPROVE') {
      await createNotificationsSafe(pool, current.RequesterUserID, {
        senderUserId: actor.userId,
        type: NOTIFICATION_TYPES.MATERIAL_PM_APPROVED,
        referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
        referenceId: requestId,
        title: `PM đã duyệt phiếu cấp liệu #${current.DocNo}`,
        message: `Yêu cầu #${current.DocNo} của bạn đã được PM ${signatureText} phê duyệt, đang chuyển sang Kho (Warehouse) xử lý.`,
      });
      const whRecipients = await getUserIdsByRoles(pool, [ROLES.WAREHOUSE, ROLES.ADMIN]);
      await createNotificationsSafe(pool, whRecipients, {
        senderUserId: actor.userId,
        type: NOTIFICATION_TYPES.MATERIAL_PM_APPROVED,
        referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
        referenceId: requestId,
        title: `Phiếu cấp liệu #${current.DocNo} chờ Kho xuất`,
        message: `Yêu cầu #${current.DocNo} đã được PM ${signatureText} duyệt, chờ Kho xác nhận xuất vật tư.`,
      });
    } else {
      await createNotificationsSafe(pool, current.RequesterUserID, {
        senderUserId: actor.userId,
        type: NOTIFICATION_TYPES.MATERIAL_PM_REJECTED,
        referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
        referenceId: requestId,
        title: `PM từ chối phiếu cấp liệu #${current.DocNo}`,
        message: `Yêu cầu #${current.DocNo} của bạn đã bị PM ${signatureText} từ chối. Lý do: ${String(rejectReason || '').trim() || 'Không ghi lý do'}.`,
      });
    }

    return res.json({
      success: true,
      message:
        action === 'APPROVE'
          ? 'R&D PM đã xác nhận. Phiếu đã chuyển sang R&D Warehouse Staff'
          : 'R&D PM đã từ chối phiếu',
      data: normalizeRequestRecord(updated.recordset[0]),
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 5. [Bước 3 - R&D Warehouse Staff] Xác nhận cấp phát & trừ tồn kho
exports.warehouseConfirmRequest = async (req, res) => {
  const pool = getPool(req);
  const actor = getActor(req);
  const requestId = Number(req.params.id);
  const { rdOpConfirm, npiLineConfirm, lines, warehouseSignature } = req.body;

  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  if (!actor.userId) {
    return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng' });
  }
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ success: false, message: 'RequestID không hợp lệ' });
  }
  if (!isWarehouseStaff(actor)) {
    return res.status(403).json({ success: false, message: 'Bạn không có quyền xác nhận cấp phát tại Kho R&D' });
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();

  try {
    const headerRes = await new sql.Request(tx)
      .input('RequestID', sql.Int, requestId)
      .query('SELECT * FROM dbo.NPI_MaterialRequests WITH (UPDLOCK, HOLDLOCK) WHERE RequestID = @RequestID');

    const header = headerRes.recordset[0];
    if (!header) {
      await tx.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu' });
    }
    if (header.Status !== 'PENDING_WAREHOUSE') {
      await tx.rollback();
      return res.status(409).json({
        success: false,
        message: `Chỉ phiếu đã qua PM (PENDING_WAREHOUSE) mới được Kho xác nhận xuất. Hiện tại: ${header.Status}`,
      });
    }

    const dbLinesRes = await new sql.Request(tx)
      .input('RequestID', sql.Int, requestId)
      .query('SELECT * FROM dbo.NPI_MaterialRequestLines WHERE RequestID = @RequestID ORDER BY STT ASC');

    const overrideMap = new Map();
    if (Array.isArray(lines)) {
      for (const l of lines) {
        if (l.LineID) overrideMap.set(Number(l.LineID), l);
      }
    }

    if (!dbLinesRes.recordset.length) {
      await tx.rollback();
      return res.status(409).json({ success: false, message: 'Phiếu không có dòng vật tư.' });
    }
    const finalLinesSnapshot = [];

    for (const line of dbLinesRes.recordset) {
      const ov = overrideMap.get(Number(line.LineID)) || {};
      const lotId = (ov.LotID ?? ov.lotId ?? line.LotID ?? '').trim() || null;
      const iqcResult = (ov.IQC_Result ?? ov.iqcResult ?? line.IQC_Result ?? '').trim() || null;
      const qtyToIssue = Number(ov.Quantity ?? ov.quantity ?? line.Quantity);

      if (!Number.isFinite(qtyToIssue) || qtyToIssue <= 0) {
        await tx.rollback();
        return res.status(400).json({
          success: false,
          message: `Số lượng cấp phát ở dòng STT ${line.STT} phải > 0`,
        });
      }

      await new sql.Request(tx)
        .input('LineID', sql.Int, line.LineID)
        .input('LotID', sql.VarChar(100), lotId)
        .input('IQC_Result', sql.VarChar(30), iqcResult)
        .input('Quantity', sql.Decimal(18, 4), qtyToIssue)
        .query(`
          UPDATE dbo.NPI_MaterialRequestLines
          SET LotID = @LotID, IQC_Result = @IQC_Result, Quantity = @Quantity
          WHERE LineID = @LineID;
        `);

      finalLinesSnapshot.push({ ...line, LotID: lotId, IQC_Result: iqcResult, Quantity: qtyToIssue });

      // Resolve MaterialID nếu dòng NPI thiếu MaterialID
      // Thứ tự ưu tiên an toàn (khớp đúng schema thật của dbo.Materials & dbo.InventoryLots):
      // 1. Lấy từ payload override hoặc cột MaterialID của dòng phiếu.
      // 2. Tra cứu trong dbo.Materials theo Description / MaterialName / tiền tố tên vật tư (vd 'HTCC_Sony_C3002 MAIN' -> 'HTCC').
      // 3. Nếu vẫn chưa có, tra cứu trong dbo.InventoryLots theo PartNo (kèm Lot_ID nếu dòng đã chỉ định mã lô).
      let materialId = (ov.MaterialID ?? ov.materialId ?? line.MaterialID)
        ? Number(ov.MaterialID ?? ov.materialId ?? line.MaterialID)
        : null;
      if (!Number.isFinite(materialId) || materialId <= 0) materialId = null;

      const cleanPartNo = String(line.LG_PartNo || '').trim() || null;
      const cleanDesc = String(line.MaterialDescription || '').trim() || null;
      const cleanPrefix =
        cleanDesc && cleanDesc.includes('_') ? cleanDesc.split('_')[0].trim() || null : null;
      const cleanConfig = String(line.Config || line.ModelConfigName || '').trim() || null;
      const lineProjectId = line.ProjectId ? Number(line.ProjectId) : null;

      if (!materialId && (cleanPartNo || cleanDesc || cleanPrefix)) {
        try {
          const matRes = await new sql.Request(tx)
            .input('LGPartNo', sql.NVarChar(150), cleanPartNo)
            .input('MaterialDesc', sql.NVarChar(255), cleanDesc)
            .input('MaterialPrefix', sql.NVarChar(150), cleanPrefix)
            .query(`
              SELECT TOP 1 MaterialID
              FROM dbo.Materials
              WHERE (@MaterialDesc IS NOT NULL AND LTRIM(RTRIM(ISNULL(Description, ''))) = @MaterialDesc)
                 OR (@LGPartNo IS NOT NULL AND LTRIM(RTRIM(ISNULL(MaterialName, ''))) = @LGPartNo)
                 OR (@MaterialDesc IS NOT NULL AND LTRIM(RTRIM(ISNULL(MaterialName, ''))) = @MaterialDesc)
                 OR (@MaterialPrefix IS NOT NULL AND LTRIM(RTRIM(ISNULL(MaterialName, ''))) = @MaterialPrefix)
              ORDER BY
                CASE
                  WHEN @MaterialDesc IS NOT NULL AND LTRIM(RTRIM(ISNULL(Description, ''))) = @MaterialDesc THEN 1
                  WHEN @LGPartNo IS NOT NULL AND LTRIM(RTRIM(ISNULL(MaterialName, ''))) = @LGPartNo THEN 2
                  WHEN @MaterialDesc IS NOT NULL AND LTRIM(RTRIM(ISNULL(MaterialName, ''))) = @MaterialDesc THEN 3
                  ELSE 4
                END,
                MaterialID ASC
            `);
          if (matRes.recordset && matRes.recordset.length > 0) {
            materialId = Number(matRes.recordset[0].MaterialID);
          }
        } catch (matErr) {
          console.warn('[warehouseConfirm] Lỗi tra cứu dbo.Materials:', matErr.message);
        }

        if (!materialId && cleanPartNo) {
          try {
            const lotMatRes = await new sql.Request(tx)
              .input('LGPartNo', sql.NVarChar(150), cleanPartNo)
              .input('LotCode', sql.NVarChar(100), lotId)
              .query(`
                SELECT TOP 1 MaterialID
                FROM dbo.InventoryLots
                WHERE MaterialID IS NOT NULL
                  AND LTRIM(RTRIM(ISNULL(PartNo, ''))) = @LGPartNo
                  AND (@LotCode IS NULL OR LTRIM(RTRIM(ISNULL(Lot_ID, ''))) = @LotCode)
                ORDER BY LotRecordId ASC
              `);
            if (lotMatRes.recordset && lotMatRes.recordset.length > 0) {
              materialId = Number(lotMatRes.recordset[0].MaterialID);
            }
          } catch (lotMatErr) {
            console.warn('[warehouseConfirm] Lỗi tra cứu MaterialID từ InventoryLots:', lotMatErr.message);
          }
        }

        if (materialId) {
          await new sql.Request(tx)
            .input('LineID', sql.Int, line.LineID)
            .input('MaterialID', sql.Int, materialId)
            .query(`UPDATE dbo.NPI_MaterialRequestLines SET MaterialID = @MaterialID WHERE LineID = @LineID;`);
        }
      }

      if (!materialId) {
        await tx.rollback();
        const itemRef = [cleanPartNo, cleanDesc].filter(Boolean).join(' / ') || 'không có mã';
        return res.status(409).json({
          success: false,
          message: `Chưa xác định được vật tư tại dòng ${line.STT} (${itemRef}). Vật tư chưa có trong danh mục Materials / InventoryLots hoặc chưa khớp mã lô.`,
        });
      }
      let lotRow = null;
      let matchedLotId = null;

      // Ưu tiên 1: Nếu có LotID chỉ định, tìm đúng lot khớp MaterialID + Lot_ID (ưu tiên khớp ProjectId & Config; không tự đổi sang lô khác)
      if (lotId) {
        const lotReq = new sql.Request(tx)
          .input('MaterialID', sql.Int, materialId)
          .input('LotCode', sql.NVarChar(100), lotId)
          .input('Qty', sql.Decimal(18, 4), qtyToIssue)
          .input('ProjectId', sql.Int, lineProjectId)
          .input('Config', sql.NVarChar(100), cleanConfig);

        const lotLookup = await lotReq.query(
          `SELECT TOP 1 LotRecordId AS InventoryLotID, Lot_ID AS LotCode, StockQty
           FROM dbo.InventoryLots WITH (UPDLOCK, HOLDLOCK)
           WHERE MaterialID = @MaterialID AND LTRIM(RTRIM(ISNULL(Lot_ID, ''))) = @LotCode AND StockQty >= @Qty
           ORDER BY
             CASE WHEN @ProjectId IS NOT NULL AND ProjectId = @ProjectId THEN 0 ELSE 1 END,
             CASE WHEN @Config IS NOT NULL AND LTRIM(RTRIM(ISNULL(Config, ''))) = @Config THEN 0 ELSE 1 END,
             LotRecordId ASC`
        );
        lotRow = lotLookup.recordset[0];
        matchedLotId = lotId;
      }

      // Chỉ tự chọn lô khi người dùng không chỉ định mã lô.
      if (!lotId) {
        const lotReq = new sql.Request(tx)
          .input('MaterialID', sql.Int, materialId)
          .input('Qty', sql.Decimal(18, 4), qtyToIssue)
          .input('ProjectId', sql.Int, lineProjectId)
          .input('Config', sql.NVarChar(100), cleanConfig);

        const lotLookup = await lotReq.query(
          `SELECT TOP 1 LotRecordId AS InventoryLotID, Lot_ID AS LotCode, StockQty
           FROM dbo.InventoryLots WITH (UPDLOCK, HOLDLOCK)
           WHERE MaterialID = @MaterialID AND StockQty >= @Qty
           ORDER BY
             CASE WHEN @ProjectId IS NOT NULL AND ProjectId = @ProjectId THEN 0 ELSE 1 END,
             CASE WHEN @Config IS NOT NULL AND LTRIM(RTRIM(ISNULL(Config, ''))) = @Config THEN 0 ELSE 1 END,
             LotRecordId ASC`
        );
        lotRow = lotLookup.recordset[0];
        matchedLotId = lotRow ? lotRow.LotCode : null;
      }

      if (!lotRow || Number(lotRow.StockQty) < qtyToIssue) {
        await tx.rollback();
        const itemLabel = [cleanPartNo, cleanDesc].filter(Boolean).join(' / ') || `MaterialID #${materialId}`;
        const lotHint = lotId ? ` · Lô ${lotId}` : '';
        return res.status(400).json({
          success: false,
          message: `Không đủ tồn kho cho dòng STT ${line.STT} (${itemLabel}${lotHint}) - yêu cầu ${qtyToIssue} ${line.Unit || ''}`,
        });
      }

      // Ghi nhận lô được chọn tự động trên dòng phiếu.
      if (matchedLotId && String(matchedLotId) !== String(lotId)) {
        await new sql.Request(tx)
          .input('LineID', sql.Int, line.LineID)
          .input('LotID', sql.VarChar(100), matchedLotId)
          .query(`UPDATE dbo.NPI_MaterialRequestLines SET LotID = @LotID WHERE LineID = @LineID;`);
      }

      // Trừ tồn kho trên dbo.InventoryLots (CHỈ 1 lần — đã fix bug trùng lặp)
      const deducted = await new sql.Request(tx)
        .input('InventoryLotID', sql.BigInt, lotRow.InventoryLotID)
        .input('Qty', sql.Decimal(18, 4), qtyToIssue)
        .query(`
          UPDATE dbo.InventoryLots
          SET StockQty = StockQty - @Qty
          WHERE LotRecordId = @InventoryLotID AND StockQty >= @Qty;
        `);

      if (deducted.rowsAffected[0] !== 1) {
        await tx.rollback();
        return res.status(409).json({ success: false, message: 'Tồn kho đã thay đổi, vui lòng tải lại.' });
      }
      Object.assign(finalLinesSnapshot[finalLinesSnapshot.length - 1], { LotID: matchedLotId, MaterialID: materialId });

      // Ghi log giao dịch xuất kho vào dbo.InventoryTransactions (chuẩn hóa: OUTBOUND, LotRecordId, Quantity > 0)
      await new sql.Request(tx)
        .input('LotRecordId', sql.BigInt, lotRow.InventoryLotID)
        .input('TransactionType', sql.VarChar(20), 'OUTBOUND')
        .input('TransactionDate', sql.Date, new Date().toISOString().slice(0, 10))
        .input('Quantity', sql.Int, Math.round(qtyToIssue))
        .input('EmployeeID', sql.Int, Number(actor.userId))
        .input('DRI_Name', sql.NVarChar(100), String(actor.name || '').slice(0, 100) || null)
        .input('Note', sql.NVarChar(500), 'Xuất kho NPI phiếu ' + header.DocNo)
        .input('ReferenceNo', sql.NVarChar(60), String(header.DocNo || '').slice(0, 60))
        .input('MaterialID', sql.Int, materialId)
        .input('BuildID', sql.Int, null)
        .input('CreatedBy', sql.Int, Number(actor.userId))
        .query(`
          INSERT INTO dbo.InventoryTransactions (
            LotRecordId, TransactionType, TransactionDate, Quantity, EmployeeID,
            DRI_Name, Note, ReferenceNo, MaterialID, BuildID, CreatedBy
          )
          VALUES (
            @LotRecordId, @TransactionType, @TransactionDate, @Quantity, @EmployeeID,
            @DRI_Name, @Note, @ReferenceNo, @MaterialID, @BuildID, @CreatedBy
          );
        `);
      // Theo kiến trúc ELT: KHÔNG ghi ngược từ Core sang bảng Staging (Web đọc trực tiếp từ Core Views).
    }

    const whFullName = await resolveActorFullName(pool, actor);
    const cleanedWhSig = stripEmailPrefix(warehouseSignature);
    const warehouseSig = cleanedWhSig || whFullName;

    const finalHeader = await new sql.Request(tx)
      .input('RequestID', sql.Int, requestId)
      .input('WarehouseStaffUserID', sql.Int, Number(actor.userId))
      .input('WarehouseStaffName', sql.NVarChar(150), warehouseSig)
      .input('RdOpConfirm', sql.NVarChar(150), (rdOpConfirm || '').trim() || null)
      .input('NpiLineConfirm', sql.NVarChar(150), (npiLineConfirm || '').trim() || null)
      .query(`
        UPDATE dbo.NPI_MaterialRequests
        SET
          Status = 'COMPLETED',
          WarehouseStaffUserID = @WarehouseStaffUserID,
          WarehouseStaffName = @WarehouseStaffName,
          WarehouseConfirmedAt = GETDATE(),
          RdOpConfirm = COALESCE(@RdOpConfirm, RdOpConfirm),
          NpiLineConfirm = COALESCE(@NpiLineConfirm, NpiLineConfirm),
          UpdatedAt = GETDATE()
        OUTPUT INSERTED.*
        WHERE RequestID = @RequestID;
      `);

    await tx.commit();
    await logNPIAction(
      pool,
      requestId,
      'WAREHOUSE_COMPLETED',
      'WAREHOUSE_CONFIRM',
      actor,
      whFullName,
      warehouseSig,
      buildLogSnapshot(finalLinesSnapshot),
      'R&D Warehouse Staff đã xác nhận cấp phát và trừ tồn kho',
      null
    );

    // Trigger thong bao cho nguoi tao phieu khi Kho hoan tat cap phat
    await createNotificationsSafe(pool, header.RequesterUserID, {
      senderUserId: actor.userId,
      type: NOTIFICATION_TYPES.MATERIAL_WAREHOUSE_APPROVED,
      referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
      referenceId: requestId,
      title: `Kho đã hoàn tất cấp phát #${header.DocNo}`,
      message: `Kho (${warehouseSig}) đã duyệt và chuẩn bị xong vật tư cho phiếu #${header.DocNo}. Bạn có thể đến nhận ngay.`,
    });

    return res.json({
      success: true,
      message: 'R&D Warehouse Staff đã xác nhận cấp phát và cập nhật tồn kho thành công',
      data: normalizeRequestRecord(finalHeader.recordset[0]),
    });
  } catch (err) {
    try { await tx.rollback(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 6. Xuất Excel bản cứng ký tay trực tiếp từ form (KHÔNG bắt buộc gửi duyệt PM)
exports.exportExcelManual = async (req, res) => {
  try {
    const { requestDate, requesterName, pmName, remark, lines } = req.body || {};
    if (!Array.isArray(lines) || lines.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Cần có ít nhất 1 dòng vật tư để xuất file Excel.',
      });
    }

    const { buffer, fileName } = await generateNpiIssuanceExcel({
      requestDate,
      requesterName: stripEmailPrefix(requesterName) || '',
      pmName: stripEmailPrefix(pmName) || '',
      remark: remark || '',
      lines,
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Export-Filename', fileName);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Lỗi xuất Excel phiếu NPI:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể tạo file Excel: ' + err.message,
    });
  }
};