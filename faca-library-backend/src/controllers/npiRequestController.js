const sql = require('mssql');
const { syncNpiOutboundToStaging } = require('../services/npiStagingSyncService');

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

// Chuẩn hóa tên trả về cho record để không bao giờ dính email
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

  const { UserFullName, PmUserFullName, WhUserFullName, ...cleanRow } = row;
  return {
    ...cleanRow,
    RequesterName: reqName,
    PmConfirmedByName: pmName,
    WarehouseStaffName: whName,
  };
};

const isPmUser = (actor) => actor.roleId === 1 || actor.roleName === 'ADMIN';

const isWarehouseStaff = (actor) =>
  actor.roleId === 1 ||
  actor.roleName.includes('WAREHOUSE') ||
  actor.roleName.includes('WH') ||
  actor.roleName === 'ADMIN';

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

// 0. Lấy danh sách ADMIN làm R&D PM duyệt bước 1
exports.getPmUsers = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  try {
    const result = await pool.request().query(`
      SELECT u.user_id, u.full_name, u.email, u.department, u.role_id, u.is_active, r.role_name
      FROM dbo.users u
      LEFT JOIN dbo.roles r ON u.role_id = r.role_id
      WHERE u.is_active = 1 AND (u.role_id = 1 OR UPPER(r.role_name) = 'ADMIN');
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
    const pmRole = String(pmUser?.role_name || pmUser?.RoleName || pmUser?.role || '').toUpperCase();
    if (!pmUser || !(pmUser.is_active === 1 || pmUser.is_active === true) || (Number(pmUser.role_id) !== 1 && pmRole !== 'ADMIN')) {
      return res.status(400).json({ success: false, message: 'Người duyệt PM phải là tài khoản ADMIN đang hoạt động' });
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
      const lineData = {
        STT: i + 1,
        MbomId: l.MbomId || l.mbomId ? Number(l.MbomId ?? l.mbomId) : null,
        MaterialID: l.MaterialID || l.materialId ? Number(l.MaterialID ?? l.materialId) : null,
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
            RequestID, MbomId, STT, MaterialID, ModelConfigName, MaterialDescription,
            LG_PartNo, Config, LotID, Quantity, Unit, IQC_Result
          )
          VALUES (
            @RequestID, @MbomId, @STT, @MaterialID, @ModelConfigName, @MaterialDescription,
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

// 2. Lấy danh sách phiếu
exports.listRequests = async (req, res) => {
  const pool = getPool(req);
  const actor = getActor(req);
  const { status, queue } = req.query;

  try {
    const request = pool.request();
    const whereClauses = ['1=1'];

    if (status) {
      request.input('Status', sql.VarChar(30), status);
      whereClauses.push('r.Status = @Status');
    }

    if (queue === 'pm_pending') {
      whereClauses.push("r.Status = 'PENDING_PM'");
      if (actor.roleId !== 1 && actor.roleName !== 'ADMIN') {
        request.input('UserId', sql.Int, Number(actor.userId));
        whereClauses.push('(r.AssignedPmUserID = @UserId OR r.AssignedPmUserID IS NULL)');
      }
    } else if (queue === 'wh_pending') {
      whereClauses.push("r.Status = 'PENDING_WAREHOUSE'");
    } else if (queue === 'mine') {
      request.input('UserId', sql.Int, Number(actor.userId));
      whereClauses.push('r.RequesterUserID = @UserId');
    }

    const result = await request.query(`
      SELECT
        r.*,
        reqUser.full_name AS UserFullName,
        pmUser.full_name AS PmUserFullName,
        whUser.full_name AS WhUserFullName
      FROM dbo.NPI_MaterialRequests r
      LEFT JOIN dbo.users reqUser ON r.RequesterUserID = reqUser.user_id
      LEFT JOIN dbo.users pmUser ON r.PmConfirmedByUserID = pmUser.user_id
      LEFT JOIN dbo.users whUser ON r.WarehouseStaffUserID = whUser.user_id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY r.CreatedAt DESC;
    `);
    const cleaned = (result.recordset || []).map(normalizeRequestRecord);
    return res.json({ success: true, data: cleaned });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 3. Lấy chi tiết 1 phiếu + danh sách dòng vật tư
exports.getRequestById = async (req, res) => {
  const pool = getPool(req);
  const requestId = Number(req.params.id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ success: false, message: 'RequestID không hợp lệ' });
  }

  try {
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

    const reqLines = await pool
      .request()
      .input('RequestID', sql.Int, requestId)
      .query('SELECT * FROM dbo.NPI_MaterialRequestLines WHERE RequestID = @RequestID ORDER BY STT ASC');

    return res.json({
      success: true,
      data: { ...normalizeRequestRecord(reqHeader.recordset[0]), lines: reqLines.recordset },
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
        WHERE RequestID = @RequestID;
      `);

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
      .query('SELECT * FROM dbo.NPI_MaterialRequests WHERE RequestID = @RequestID');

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

    const finalLinesSnapshot = [];

    for (const line of dbLinesRes.recordset) {
      const ov = overrideMap.get(Number(line.LineID)) || {};
      const lotId = (ov.LotID ?? ov.lotId ?? line.LotID ?? '').trim() || null;
      const iqcResult = (ov.IQC_Result ?? ov.iqcResult ?? line.IQC_Result ?? '').trim() || null;
      const qtyToIssue = Number(ov.Quantity ?? ov.quantity ?? line.Quantity);

      if (Number.isNaN(qtyToIssue) || qtyToIssue <= 0) {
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

      // Resolve MaterialID nếu dòng NPI thiếu MaterialID (tra cứu từ dbo.Materials theo LG_PartNo / MaterialDescription)
      let materialId = line.MaterialID ? Number(line.MaterialID) : null;
      if (!materialId && (line.LG_PartNo || line.MaterialDescription)) {
        try {
          const matReq = new sql.Request(tx)
            .input('LGPartNo', sql.VarChar(100), line.LG_PartNo || null)
            .input('MaterialDesc', sql.NVarChar(255), line.MaterialDescription || null);
          const matRes = await matReq.query(`
            SELECT TOP 1 MaterialID
            FROM dbo.Materials
            WHERE (@LGPartNo IS NOT NULL AND LG_PartNo = @LGPartNo)
               OR (@MaterialDesc IS NOT NULL AND MaterialDescription = @MaterialDesc)
            ORDER BY MaterialID ASC
          `);
          if (matRes.recordset && matRes.recordset.length > 0) {
            materialId = Number(matRes.recordset[0].MaterialID);
            await new sql.Request(tx)
              .input('LineID', sql.Int, line.LineID)
              .input('MaterialID', sql.Int, materialId)
              .query(`UPDATE dbo.NPI_MaterialRequestLines SET MaterialID = @MaterialID WHERE LineID = @LineID;`);
          }
        } catch (_) {
          // Bỏ qua lỗi tra cứu MaterialID, tiếp tục xử lý nếu có thể
        }
      }

      if (materialId) {
        let lotRow = null;
        let matchedLotId = null;

        // Ưu tiên 1: Nếu có LotID, tìm lot khớp chính xác MaterialID + Lot_ID
        if (lotId) {
          const lotReq = new sql.Request(tx)
            .input('MaterialID', sql.Int, materialId)
            .input('LotCode', sql.VarChar(100), lotId)
            .input('Qty', sql.Decimal(18, 4), qtyToIssue);

          const lotLookup = await lotReq.query(
            `SELECT TOP 1 LotRecordId AS InventoryLotID, Lot_ID AS LotCode, StockQty FROM dbo.InventoryLots WHERE MaterialID = @MaterialID AND Lot_ID = @LotCode`
          );
          lotRow = lotLookup.recordset[0];
          matchedLotId = lotId;
        }

        // Ưu tiên 2: Nếu không tìm thấy theo LotID (hoặc không có LotID), tìm lot bất kỳ của MaterialID có đủ tồn kho
        if (!lotRow) {
          const lotReq = new sql.Request(tx)
            .input('MaterialID', sql.Int, materialId)
            .input('Qty', sql.Decimal(18, 4), qtyToIssue);

          const lotLookup = await lotReq.query(
            `SELECT TOP 1 LotRecordId AS InventoryLotID, Lot_ID AS LotCode, StockQty FROM dbo.InventoryLots WHERE MaterialID = @MaterialID AND StockQty >= @Qty ORDER BY LotRecordId ASC`
          );
          lotRow = lotLookup.recordset[0];
          matchedLotId = lotRow ? lotRow.LotCode : null;
        }

        if (!lotRow || Number(lotRow.StockQty) < qtyToIssue) {
          await tx.rollback();
          return res.status(400).json({
            success: false,
            message: `Không đủ tồn kho cho dòng STT ${line.STT} (${line.MaterialDescription || line.MaterialID}) - yêu cầu ${qtyToIssue} ${line.Unit || ''}`,
          });
        }

        // Nếu lotId ban đầu không khớp nhưng đã tìm được lot khác, cập nhật LotID trên dòng phiếu để ghi nhận thực tế
        if (lotId && matchedLotId && String(matchedLotId) !== String(lotId)) {
          await new sql.Request(tx)
            .input('LineID', sql.Int, line.LineID)
            .input('LotID', sql.VarChar(100), matchedLotId)
            .query(`UPDATE dbo.NPI_MaterialRequestLines SET LotID = @LotID WHERE LineID = @LineID;`);
        }

        // Trừ tồn kho trên dbo.InventoryLots (CHỈ 1 lần — đã fix bug trùng lặp)
        await new sql.Request(tx)
          .input('InventoryLotID', sql.Int, lotRow.InventoryLotID)
          .input('Qty', sql.Decimal(18, 4), qtyToIssue)
          .query(`
            UPDATE dbo.InventoryLots
            SET StockQty = StockQty - @Qty
            WHERE LotRecordId = @InventoryLotID AND StockQty >= @Qty;
          `);

        // Ghi log giao dịch xuất kho vào dbo.InventoryTransactions (chuẩn hóa: OUTBOUND, Quantity DECIMAL, ReferenceNo = DocNo)
        await new sql.Request(tx)
          .input('InventoryLotID', sql.Int, lotRow.InventoryLotID)
          .input('TransactionType', sql.VarChar(20), 'OUTBOUND')
          .input('TransactionDate', sql.Date, new Date().toISOString().slice(0, 10))
          .input('Quantity', sql.Decimal(18, 4), qtyToIssue)
          .input('EmployeeID', sql.Int, Number(actor.userId))
          .input('Note', sql.NVarChar(500), 'Xuất kho NPI phiếu ' + header.DocNo)
          .input('ReferenceNo', sql.NVarChar(60), String(header.DocNo || '').slice(0, 60))
          .input('LotCode', sql.NVarChar(50), String(lotId || matchedLotId || '').slice(0, 50))
          .input('MaterialID', sql.Int, materialId)
          .input('BuildID', sql.Int, null)
          .input('CreatedBy', sql.Int, Number(actor.userId))
          .query(`
            INSERT INTO dbo.InventoryTransactions (
              InventoryLotID, TransactionType, TransactionDate, Quantity, EmployeeID,
              Note, ReferenceNo, LotCode, MaterialID, BuildID, CreatedBy
            )
            VALUES (
              @InventoryLotID, @TransactionType, @TransactionDate, @Quantity, @EmployeeID,
              @Note, @ReferenceNo, @LotCode, @MaterialID, @BuildID, @CreatedBy
            );
          `);

        // Đồng bộ xuất kho sang bảng dbo.Staging_* (trong cùng transaction)
        try {
          const syncResult = await syncNpiOutboundToStaging(
            pool, tx, line, qtyToIssue, lotId || matchedLotId || null, actor.name, Number(actor.userId), String(header.DocNo || '')
          );
          if (!syncResult.synced) {
            console.warn('[NPI Warehouse Confirm] Staging sync skipped for line STT ' + line.STT + ': ' + syncResult.reason);
          }
        } catch (syncErr) {
          console.warn('[NPI Warehouse Confirm] Staging sync error for line STT ' + line.STT + ':', syncErr.message);
          // Không rollback toàn bộ giao dịch do lỗi sync staging — chỉ log cảnh báo
        }
      }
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