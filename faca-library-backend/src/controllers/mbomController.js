// controllers/mbomController.js
// API tra cứu & import MBOM cho hệ thống FACTS (FACA_DB).
// - GET    /api/mbom/configs            : danh sách cấu hình (dropdown Model-Config Name)
// - GET    /api/mbom/items?mbomId=&config=&materialType=&q= : danh sách vật tư đã đối chiếu
// - GET    /api/mbom/resolve-part-no?mbomId=&config=&materialDescription=&materialType= : tra cứu nhanh LgPartNo
// - GET    /api/mbom/:mbomId/processes  : danh sách công đoạn/spec của cấu hình
// - POST   /api/mbom/import             : import file .xlsx (admin), transaction

const sql = require('mssql');
const path = require('path');
const os = require('os');
const fs = require('fs');
const multer = require('multer');
const XLSX = require('xlsx');
const { poolPromise } = require('../config/db');

const getPool = (req) => req.app.get('dbPool') || global.dbPool;

// ---------------------------------------------------------------------------
// Multer: lưu file Excel tạm vào thư mục hệ thống (không để lại upload static)
// ---------------------------------------------------------------------------
const excelStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const tmpDir = path.join(os.tmpdir(), 'faca-mbom-imports');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    cb(null, tmpDir);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `mbom-import-${unique}${ext}`);
  },
});

const xlsxFileFilter = (req, file, cb) => {
  const allowed = ['.xlsx', '.xls'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Chỉ hỗ trợ tệp Excel (.xlsx, .xls).'));
  }
};

exports.upload = multer({
  storage: excelStorage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: xlsxFileFilter,
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const cleanStr = (val) => {
  if (val == null) return null;
  const s = String(val).trim();
  return s === '' || s.toLowerCase() === 'none' ? null : s;
};

const cleanNumber = (val) => {
  if (val == null || val === '') return null;
  const n = Number(String(val).replace(/,/g, '').trim());
  return Number.isNaN(n) ? null : n;
};

// Cột Excel (1-based): A..H = cấu hình, I..Q = LG PartNo (9 cột), V..AD = Material Description (9 cột)
const PART_NO_COLS = [8, 9, 10, 11, 12, 13, 14, 15, 16];
const DESC_COLS = [21, 22, 23, 24, 25, 26, 27, 28, 29];
const DATA_START_ROW_INDEX = 2; // dòng 3 (1-based) = index 2

// Danh sách mã Model có thể nhận diện tự động khi import
const KNOWN_MODELS = ['PSM', 'PDX', 'ATW', 'BOS', 'CHS', 'CLO', 'RENO', 'SBN', 'SC_A'];

// Trích xuất mã Model từ ConfigCode / BomRefCode (vd: 'PSM_C2001B' -> 'PSM', 'MBOM-ATW-C2-001' -> 'ATW')
const extractModelFromConfig = (config) => {
  const code = String(config.ConfigCode || config.BomRefCode || '').toUpperCase();
  for (const model of KNOWN_MODELS) {
    if (code.startsWith(`${model}_`) || code.includes(`-${model}-`) || code.includes(`_${model}_`)) {
      return model;
    }
  }
  return null;
};

// Chuẩn hóa ModelName cho một config record (ưu tiên giá trị DB, sau đó suy ra từ mã)
const normalizeModelName = (config) => {
  const dbModel = config.ModelName ? String(config.ModelName).trim() : '';
  if (dbModel) return dbModel;
  return extractModelFromConfig(config) || '';
};

// Danh sách mã Model có thể nhận diện tự động khi import (PSM, PDX, ATW...)
const detectModel = (configName, configCode, bomRefCode, sourceFile, sheetName) => {
  // Ưu tiên tên sheet (mỗi sheet = 1 model)
  if (sheetName) {
    const sheetUpper = String(sheetName).trim().toUpperCase();
    for (const model of KNOWN_MODELS) {
      if (sheetUpper.startsWith(`${model}_`) || sheetUpper.includes(`-${model}-`) || sheetUpper === model) {
        return model;
      }
    }
    for (const model of KNOWN_MODELS) {
      if (sheetUpper.includes(model)) return model;
    }
  }
  const text = `${configName || ''} ${configCode || ''} ${bomRefCode || ''} ${sourceFile || ''}`;
  for (const model of KNOWN_MODELS) {
    if (new RegExp(`\\b${model}\\b`, 'i').test(text)) return model;
  }
  return null;
};

// ---------------------------------------------------------------------------
// GET /api/mbom/models : danh sách Model phân biệt có trong MbomConfigs
// ---------------------------------------------------------------------------
exports.listModels = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  try {
    const result = await pool.request().query(`
      SELECT MbomId, ConfigCode, ConfigName, BomRefCode, ModelName
      FROM dbo.MbomConfigs
    `);
    const models = new Set();
    for (const row of result.recordset || []) {
      const m = normalizeModelName(row);
      if (m) models.add(m);
    }
    return res.json({ success: true, data: Array.from(models).sort() });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/mbom/configs  (?model= để lọc theo Model)
// ---------------------------------------------------------------------------
exports.listConfigs = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }

  const model = (req.query.model || '').trim() || null;

  try {
    const request = pool.request();
    if (model) request.input('Model', sql.NVarChar(100), model);

    const result = await request.query(`
      SELECT
        MbomId, ConfigCode, ConfigName, BomRefCode, Flow, ModelName,
        ZeCode, Packaging, Apn, MainInputQty
      FROM dbo.MbomConfigs
      ${model ? 'WHERE ModelName = @Model' : ''}
      ORDER BY ImportedAt DESC, MbomId DESC
    `);
    // Chuẩn hóa ModelName trong kết quả (suy ra từ ConfigCode/BomRefCode nếu DB là NULL)
    const data = (result.recordset || []).map((row) => ({
      ...row,
      ModelName: normalizeModelName(row) || row.ModelName || null,
    }));
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/mbom/items?mbomId=&config=&materialType=&q=
// Trả về danh sách vật tư đã đối chiếu Config + Combination IBOM LGIT Part No.
// Kèm gợi ý SuggestedLotId từ bảng tồn kho nếu khớp MaterialDescription hoặc Config.
// ---------------------------------------------------------------------------
exports.listItems = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }

  const mbomId = req.query.mbomId ? Number(req.query.mbomId) : null;
  const config = (req.query.config || '').trim() || null;
  const materialType = (req.query.materialType || '').trim() || null;
  const q = (req.query.q || '').trim() || null;

  const hasMbomId = Number.isInteger(mbomId) && mbomId > 0;
  const hasConfig = !!config;
  const hasMaterialType = !!materialType;
  const hasQ = !!q;

  const request = pool.request();
  if (hasMbomId) request.input('MbomId', sql.Int, mbomId);
  if (hasConfig) request.input('Config', sql.NVarChar(200), config);
  if (hasMaterialType) request.input('MaterialType', sql.NVarChar(50), materialType);
  if (hasQ) request.input('Q', sql.NVarChar(100), `%${q}%`);

  // Xây dựng WHERE clause theo ưu tiên đối chiếu
  const conditions = [];
  if (hasMbomId) conditions.push('i.MbomId = @MbomId');
  if (hasConfig && hasMaterialType) {
    conditions.push('i.ConfigName = @Config AND i.MaterialType = @MaterialType');
  } else if (hasConfig) {
    conditions.push('i.ConfigName = @Config');
  } else if (hasMaterialType) {
    conditions.push('i.MaterialType = @MaterialType');
  }
  if (hasQ) {
    conditions.push('(i.MaterialDescription LIKE @Q OR i.LgPartNo LIKE @Q OR i.ConfigName LIKE @Q OR i.MaterialType LIKE @Q)');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = 'ORDER BY i.MaterialType, i.MaterialDescription';

  // Subquery gợi ý Lot ID từ tồn kho hiện có
  const lotSubquery = `
    (SELECT TOP 1 il.Lot_ID
     FROM dbo.InventoryLots il
     LEFT JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
     WHERE il.StockQty > 0
       AND (il.Config = i.ConfigName OR m.MaterialName LIKE i.MaterialDescription OR i.MaterialDescription LIKE m.MaterialName)
     ORDER BY il.StockQty DESC, il.LotRecordId DESC) AS SuggestedLotId
  `;

  const query = `
    SELECT TOP 100
      i.MbomItemId, i.MbomId, i.MaterialType, i.MaterialDescription,
      i.LgPartNo, i.ConfigName, ${lotSubquery}
    FROM dbo.MbomItems i
    ${whereClause}
    ${orderBy}
  `;

  try {
    const result = await request.query(query);
    const data = (result.recordset || []).map((row) => ({
      MbomItemId: row.MbomItemId,
      MbomId: row.MbomId,
      MaterialType: row.MaterialType || '',
      MaterialDescription: row.MaterialDescription || '',
      LgPartNo: row.LgPartNo || '',
      ConfigName: row.ConfigName || '',
      SuggestedLotId: row.SuggestedLotId || '',
    }));
    return res.json({ success: true, data });
  } catch (err) {
    // Fallback: nếu bảng tồn kho chưa sẵn sàng, trả về dữ liệu MBOM gộp gợi ý LotId trống
    const fallbackQuery = `
      SELECT TOP 100
        i.MbomItemId, i.MbomId, i.MaterialType, i.MaterialDescription,
        i.LgPartNo, i.ConfigName,
        CAST(NULL AS NVARCHAR(100)) AS SuggestedLotId
      FROM dbo.MbomItems i
      ${whereClause}
      ${orderBy}
    `;
    try {
      const result = await request.query(fallbackQuery);
      const data = (result.recordset || []).map((row) => ({
        MbomItemId: row.MbomItemId,
        MbomId: row.MbomId,
        MaterialType: row.MaterialType || '',
        MaterialDescription: row.MaterialDescription || '',
        LgPartNo: row.LgPartNo || '',
        ConfigName: row.ConfigName || '',
        SuggestedLotId: '',
      }));
      return res.json({
        success: true,
        data,
        warning: 'Không truy vấn được gợi ý tồn kho (bảng InventoryLots/Materials chưa sẵn sàng).',
      });
    } catch (err2) {
      return res.status(500).json({ success: false, message: err2.message });
    }
  }
};

// ---------------------------------------------------------------------------
// GET /api/mbom/resolve-part-no?mbomId=&config=&materialDescription=&materialType=
// Tra cứu nhanh LgPartNo theo logic đối chiếu Config + Combination IBOM LGIT Part No.
// Thứ tự ưu tiên:
//   1. MbomId + MaterialType + MaterialDescription (khớp chính xác)
//   2. Config + MaterialType
//   3. Config + MaterialDescription
//   4. MaterialDescription (toàn bộ MbomItems)
//   5. MaterialType (toàn bộ MbomItems)
// ---------------------------------------------------------------------------
exports.resolvePartNo = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }

  const mbomId = req.query.mbomId ? Number(req.query.mbomId) : null;
  const config = (req.query.config || '').trim() || null;
  const materialDescription = (req.query.materialDescription || '').trim() || null;
  const materialType = (req.query.materialType || '').trim() || null;

  if (!mbomId && !config && !materialDescription && !materialType) {
    return res.status(400).json({ success: false, message: 'Thiếu tham số tra cứu' });
  }

  const request = pool.request();
  if (mbomId) request.input('MbomId', sql.Int, mbomId);
  if (config) request.input('Config', sql.NVarChar(200), config);
  if (materialDescription) request.input('MaterialDescription', sql.NVarChar(255), materialDescription);
  if (materialType) request.input('MaterialType', sql.NVarChar(50), materialType);

  // Thứ tự ưu tiên đối chiếu (Lookup Waterfall)
  const queries = [];

  // Ưu tiên 1: MbomId + MaterialType + MaterialDescription (khớp chính xác)
  if (mbomId && materialType && materialDescription) {
    queries.push(`
      SELECT TOP 1 MbomItemId, MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
      FROM dbo.MbomItems
      WHERE MbomId = @MbomId AND MaterialType = @MaterialType AND MaterialDescription = @MaterialDescription
    `);
  }

  // Ưu tiên 2: Config + MaterialType
  if (config && materialType) {
    queries.push(`
      SELECT TOP 1 MbomItemId, MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
      FROM dbo.MbomItems
      WHERE ConfigName = @Config AND MaterialType = @MaterialType
    `);
  }

  // Ưu tiên 3: Config + MaterialDescription
  if (config && materialDescription) {
    queries.push(`
      SELECT TOP 1 MbomItemId, MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
      FROM dbo.MbomItems
      WHERE ConfigName = @Config AND MaterialDescription = @MaterialDescription
    `);
  }

  // Ưu tiên 4: MaterialDescription (toàn bộ)
  if (materialDescription) {
    queries.push(`
      SELECT TOP 5 MbomItemId, MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
      FROM dbo.MbomItems
      WHERE MaterialDescription = @MaterialDescription
    `);
  }

  // Ưu tiên 5: MaterialType (toàn bộ)
  if (materialType) {
    queries.push(`
      SELECT TOP 5 MbomItemId, MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
      FROM dbo.MbomItems
      WHERE MaterialType = @MaterialType
    `);
  }

  let results = [];
  try {
    for (const q of queries) {
      const result = await request.query(q);
      if (result.recordset && result.recordset.length > 0) {
        results = result.recordset.map((row) => ({
          MbomItemId: row.MbomItemId,
          MbomId: row.MbomId,
          MaterialType: row.MaterialType || '',
          MaterialDescription: row.MaterialDescription || '',
          LgPartNo: row.LgPartNo || '',
          ConfigName: row.ConfigName || '',
        }));
        break; // Lấy nhóm kết quả đầu tiên khớp (theo thứ tự ưu tiên)
      }
    }

    return res.json({
      success: true,
      data: results,
      resolved: results.length > 0,
      lgPartNo: results[0]?.LgPartNo || null,
      suggestedConfig: results[0]?.ConfigName || null,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ---------------------------------------------------------------------------
// GET /api/mbom/:mbomId/processes
// ---------------------------------------------------------------------------
exports.listProcesses = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }
  const mbomId = Number(req.params.mbomId);
  if (!Number.isInteger(mbomId) || mbomId <= 0) {
    return res.status(400).json({ success: false, message: 'MbomId không hợp lệ' });
  }
  try {
    const result = await pool.request()
      .input('MbomId', sql.Int, mbomId)
      .query(`
        SELECT MbomProcessId, MbomId, ProcessName, MaterialSpec
        FROM dbo.MbomProcesses
        WHERE MbomId = @MbomId
        ORDER BY MbomProcessId ASC
      `);
    return res.json({ success: true, data: result.recordset || [] });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ---------------------------------------------------------------------------
// POST /api/mbom/import  (admin) — import file .xlsx trong transaction
// ---------------------------------------------------------------------------
exports.importMbom = async (req, res) => {
  const pool = getPool(req);
  if (!pool) {
    return res.status(500).json({ success: false, message: 'Chưa khởi tạo kết nối SQL Server pool' });
  }

  const roleId = Number(req.user?.role_id ?? req.user?.roleId ?? 0);
  if (roleId !== 1) {
    return res.status(403).json({ success: false, message: 'Chỉ tài khoản Admin được import dữ liệu MBOM.' });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: 'Không nhận được tệp tin Excel. Vui lòng chọn file .xlsx/.xls.',
    });
  }

  const sourceFile = path.basename(req.file.path);
  const tx = new sql.Transaction(pool);
  await tx.begin();

  let insertedConfigs = 0;
  let insertedItems = 0;
  let insertedProcesses = 0;

  try {
    const workbook = XLSX.readFile(req.file.path);

    // Xác thực: ít nhất 1 sheet có dữ liệu
    let anySheetHasData = false;
    for (const sn of workbook.SheetNames) {
      const wsRows = XLSX.utils.sheet_to_json(workbook.Sheets[sn], { header: 1, blankrows: false });
      if (wsRows && wsRows.length >= 3) { anySheetHasData = true; break; }
    }
    if (!anySheetHasData) {
      await tx.rollback();
      return res.status(400).json({
        success: false,
        message: 'File Excel không đủ dữ liệu (cần tối thiểu 3 dòng: tiêu đề, header cột, dữ liệu).',
      });
    }

    // Đọc TẤT CẢ sheet: mỗi sheet = 1 Model (vd: ATW, PDX, PSM, SC_A, SBN, CHS, CLO, RENO, BOS)
    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
      if (!rows || rows.length < 3) continue;

      const headerRow = rows[1] || [];

      for (let r = DATA_START_ROW_INDEX; r < rows.length; r += 1) {
        const row = rows[r] || [];
        const excelRowNumber = r + 1;

        const configName = cleanStr(row[0]);   // Cột A: Config
        const flow = cleanStr(row[1]);         // Cột B: Flow
        const bomRefCode = cleanStr(row[2]);   // Cột C: ID
        const zeCode = cleanStr(row[3]);       // Cột D: ZE Code
        const packaging = cleanStr(row[4]);    // Cột E: Packing
        const configCode = cleanStr(row[5]);   // Cột F: Config Code
        const apn = cleanStr(row[6]);          // Cột G: APN
        const mainInputQty = cleanNumber(row[7]); // Cột H: Main Input Quantity

        if (!configName && !configCode && !bomRefCode) {
          continue;
        }

        const finalConfigCode = configCode || configName || `CONFIG_ROW_${excelRowNumber}`;
        const finalConfigName = configName || configCode || 'UNKNOWN';

        // Tự động nhận diện Model: ưu tiên tên sheet, rồi ConfigCode/BomRefCode, rồi tên file
        const modelName = detectModel(configName, configCode, bomRefCode, sourceFile, sheetName);

        const configResult = await new sql.Request(tx)
          .input('ConfigName', sql.NVarChar(200), finalConfigName)
          .input('Flow', sql.NVarChar(100), flow)
          .input('BomRefCode', sql.NVarChar(100), bomRefCode)
          .input('ZeCode', sql.NVarChar(100), zeCode)
          .input('Packaging', sql.NVarChar(100), packaging)
          .input('ConfigCode', sql.NVarChar(100), finalConfigCode)
          .input('Apn', sql.NVarChar(100), apn)
          .input('MainInputQty', sql.Decimal(18, 4), mainInputQty)
          .input('ModelName', sql.NVarChar(100), modelName)
          .input('SourceFile', sql.NVarChar(500), sourceFile)
          .query(`
            INSERT INTO dbo.MbomConfigs (
              ConfigName, Flow, BomRefCode, ZeCode, Packaging,
              ConfigCode, Apn, MainInputQty, ModelName, SourceFile, ImportedAt
            )
            OUTPUT INSERTED.MbomId
            VALUES (
              @ConfigName, @Flow, @BomRefCode, @ZeCode, @Packaging,
              @ConfigCode, @Apn, @MainInputQty, @ModelName, @SourceFile, SYSDATETIME()
            );
          `);

        const mbomId = Number(configResult.recordset[0].MbomId);
        insertedConfigs += 1;

        for (let k = 0; k < PART_NO_COLS.length; k += 1) {
          const pCol = PART_NO_COLS[k];
          const dCol = DESC_COLS[k];

          const materialType = cleanStr(headerRow[pCol]) || `Vật tư ${k + 1}`;
          const lgPartNo = cleanStr(row[pCol]);
          const matDesc = cleanStr(row[dCol]);

          if (!matDesc && !lgPartNo) {
            continue;
          }

          await new sql.Request(tx)
            .input('MbomId', sql.Int, mbomId)
            .input('MaterialType', sql.NVarChar(50), materialType)
            .input('MaterialDescription', sql.NVarChar(255), matDesc)
            .input('LgPartNo', sql.NVarChar(100), lgPartNo)
            .input('ConfigName', sql.NVarChar(200), finalConfigName)
            .query(`
              INSERT INTO dbo.MbomItems (
                MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
              )
              VALUES (@MbomId, @MaterialType, @MaterialDescription, @LgPartNo, @ConfigName);
            `);
          insertedItems += 1;
        }

        for (let c = 30; c < headerRow.length; c += 1) {
          const processName = cleanStr(headerRow[c]);
          const processVal = cleanStr(row[c]);
          if (processName && processVal && processVal.toUpperCase() !== 'N/A') {
            await new sql.Request(tx)
              .input('MbomId', sql.Int, mbomId)
              .input('ProcessName', sql.NVarChar(200), processName)
              .input('MaterialSpec', sql.NVarChar(500), processVal)
              .query(`
                INSERT INTO dbo.MbomProcesses (MbomId, ProcessName, MaterialSpec)
                VALUES (@MbomId, @ProcessName, @MaterialSpec);
              `);
            insertedProcesses += 1;
          }
        }
      }

    }
    await tx.commit();

    return res.json({
      success: true,
      message: 'Đã import MBOM thành công.',
      data: { sourceFile, insertedConfigs, insertedItems, insertedProcesses },
    });
  } catch (err) {
    try { await tx.rollback(); } catch (_) {}
    return res.status(500).json({
      success: false,
      message: 'Lỗi import MBOM: ' + err.message,
      ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {}),
    });
  } finally {
    try {
      if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch (_) {}
  }
};
