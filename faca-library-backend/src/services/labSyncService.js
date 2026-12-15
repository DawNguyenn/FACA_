// services/labSyncService.js
const { sql } = require('../config/db');
const { makeRequest } = require('../utils/dbHelpers');
const {
  normalizeHeaderKey,
  toSqlDateOrNull,
  toDecimalOrNull,
  cleanStrOrNull,
} = require('../utils/dataFormatters');

const LAB_17_COLUMNS = [
  'Sample_Type',
  'Model',
  'Barcode',
  'VCM_ID',
  'Config',
  'Process_Stage',
  'Failure_Type',
  'Error_No',
  'Received_Date',
  'Receiver',
  'Analysis_Status',
  'DRI_FA',
  'Delivery_Date',
  'Time_Hour',
  'Current_Symptom',
  'Return_Date',
  'Note',
];

const LAB_SHEET_NAMES = [
  'ATW_Y26',
  'BOS_Y26',
  'CHS_Y_Y27',
  'CHS_Y26',
  'CLO_Y27',
  'PDX_Extra',
  'PDX_Y26',
  'PDX_Y27',
  'PSM_Y27',
  'RENO_Y26',
  'RENO_Y27',
  'SBN_Y27',
  'SC_A_Y27',
];

const LEFTOVER_SHEET_NAMES = [
  'LeftOver_CHS_Y26',
  'LeftOver_CHS_Y27',
  'LeftOver_RENO_Y26',
  'LeftOver_RENO_Y27',
  'LeftOver_BOS_Y26',
  'LeftOver_PDX_Y26',
  'LeftOver_PDX_Y27',
  'LeftOver_PSM_Y27',
  'LeftOver_ATW_Y26',
  'LeftOver_ATW_Y27',
  'LeftOver_CLO_Y27',
  'LeftOver_SC_A_Y27',
  'LeftOver_SBN_Y27',
];

const LAB_HEADER_VARIANTS = {
  STT: ['STT', 'No', 'No.'],
  Sample_Type: ['Sample_Type', 'Sample Type', 'SampleType', 'Loại mẫu', 'Loai mau'],
  Model: ['Model', 'ModelName', 'Model Name'],
  Barcode: ['Barcode', 'Bar code', 'Mã vạch', 'Ma vach'],
  VCM_ID: ['VCM_ID', 'VCM ID', 'VcmID', 'VCM'],
  Config: ['Config', 'Config Name', 'config_name'],
  Process_Stage: ['Process_Stage', 'Process Stage', 'ProcessStage', 'process_step', 'Công đoạn', 'Cong doan', 'Stage'],
  Failure_Type: ['Failure_Type', 'Failure Type', 'FailureType', 'Loại lỗi', 'Loai loi'],
  Error_No: ['Error_No', 'Error No', 'ErrorNo', 'Mã lỗi', 'Ma loi'],
  Received_Date: ['Received_Date', 'Received Date', 'ReceivedDate', 'Ngày nhận', 'Ngay nhan'],
  Receiver: ['Receiver', 'Người nhận', 'Nguoi nhan'],
  Analysis_Status: ['Analysis_Status', 'Analysis Status', 'AnalysisStatus', 'Trạng thái phân tích', 'Trang thai phan tich'],
  DRI_FA: ['DRI_FA', 'DRI FA', 'driFa', 'DRI'],
  Delivery_Date: ['Delivery_Date', 'Delivery Date', 'DeliveryDate', 'Ngày giao', 'Ngay giao'],
  Time_Hour: ['Time_Hour', 'Time Hour', 'TimeHour', 'Time(H)', 'Time (H)', 'Time (Hour)', 'Giờ', 'Gio'],
  Current_Symptom: [
    'Current_Symptom',
    'Current Symptom',
    'CurrentSymptom',
    'Failure_Status',
    'Failure Status',
    'Tình trạng lỗi',
    'Tinh trang loi',
    'Symptom',
  ],
  Return_Date: ['Return_Date', 'Return Date', 'ReturnDate', 'Ngày trả về', 'Ngay tra ve'],
  Note: ['Note', 'Ghi chú', 'Ghi chu', 'Remark'],
};

function buildHeaderLookup() {
  const map = new Map();
  for (const [canonical, variants] of Object.entries(LAB_HEADER_VARIANTS)) {
    for (const v of variants) {
      map.set(normalizeHeaderKey(v), canonical);
    }
  }
  return map;
}

const HEADER_LOOKUP = buildHeaderLookup();
let cachedLabStagingTables = null;
const stagingTableMetaCache = new Map();

/**
 * Lấy danh sách các bảng staging Lab hiện có trong DB (tự dò theo INFORMATION_SCHEMA.TABLES)
 */
async function getLabStagingTables(transactionOrPool) {
  if (Array.isArray(cachedLabStagingTables) && cachedLabStagingTables.length > 0) {
    return cachedLabStagingTables;
  }

  const res = await makeRequest(transactionOrPool).query(`
    SELECT TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA = 'dbo'
      AND TABLE_TYPE = 'BASE TABLE'
      AND (
        TABLE_NAME LIKE 'Lab[_]%'
        OR TABLE_NAME LIKE 'Staging[_]%'
      )
      AND TABLE_NAME NOT LIKE '%LeftOver%'
      AND TABLE_NAME NOT LIKE 'Lab[_]LeftOver%'
      AND TABLE_NAME <> 'Staging_SheetMeta'
      AND TABLE_NAME <> 'Staging_InventoryImport';
  `);

  const allTables = (res.recordset || []).map((r) => r.TABLE_NAME);
  const labSheetTokens = LAB_SHEET_NAMES.map((s) => s.toLowerCase());

  const matched = allTables.filter((tbl) => {
    const lower = tbl.toLowerCase();
    if (lower.startsWith('lab_') || lower.startsWith('staging_lab_')) return true;
    return labSheetTokens.some(
      (tok) =>
        lower === `lab_${tok}` ||
        lower === `staging_${tok}` ||
        lower.endsWith(`_${tok}`)
    );
  });

  cachedLabStagingTables = matched;
  return matched;
}

async function getStagingTableColumnMap(transactionOrPool, tableName) {
  if (stagingTableMetaCache.has(tableName)) {
    return stagingTableMetaCache.get(tableName);
  }

  const res = await makeRequest(transactionOrPool)
    .input('TableName', sql.VarChar(128), tableName)
    .query(`
      SELECT COLUMN_NAME, DATA_TYPE
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = @TableName;
    `);

  const actualCols = new Map();
  const canonicalToActual = {};

  for (const row of res.recordset || []) {
    actualCols.set(row.COLUMN_NAME.toLowerCase(), {
      name: row.COLUMN_NAME,
      dataType: String(row.DATA_TYPE || '').toLowerCase(),
    });
    const canonical = HEADER_LOOKUP.get(normalizeHeaderKey(row.COLUMN_NAME));
    if (canonical && !canonicalToActual[canonical]) {
      canonicalToActual[canonical] = {
        name: row.COLUMN_NAME,
        dataType: String(row.DATA_TYPE || '').toLowerCase(),
      };
    }
  }

  let primaryIdCol = actualCols.get('stagingid')?.name || null;
  if (!primaryIdCol) {
    for (const [k, v] of actualCols.entries()) {
      if (k === 'id' || k.endsWith('id')) {
        primaryIdCol = v.name;
        break;
      }
    }
  }

  const meta = { actualCols, canonicalToActual, primaryIdCol };
  stagingTableMetaCache.set(tableName, meta);
  return meta;
}

function pickTargetLabStagingTable(tables, payload = {}, ctx = {}) {
  if (!Array.isArray(tables) || tables.length === 0) return null;

  const hintRaw = String(ctx.sheetName || ctx.sourceKey || payload.Model || '')
    .trim()
    .toLowerCase()
    .replace(/^(staging_)?lab_/, '')
    .replace(/[^a-z0-9]/g, '');

  if (hintRaw) {
    const exact = tables.find(
      (t) =>
        t.toLowerCase().replace(/^(staging_)?lab_/, '').replace(/[^a-z0-9]/g, '') === hintRaw
    );
    if (exact) return exact;

    const prefixMatches = tables.filter((t) =>
      t.toLowerCase().replace(/^(staging_)?lab_/, '').replace(/[^a-z0-9]/g, '').startsWith(hintRaw)
    );
    if (prefixMatches.length > 0) {
      prefixMatches.sort((a, b) => {
        const aExtra = a.toLowerCase().includes('extra') ? 1 : 0;
        const bExtra = b.toLowerCase().includes('extra') ? 1 : 0;
        if (aExtra !== bExtra) return aExtra - bExtra;
        return b.localeCompare(a);
      });
      return prefixMatches[0];
    }
  }

  return tables.find((t) => t.toLowerCase().includes('pdx_extra')) || tables[0];
}

function bindTypedInput(req, paramName, value, dataType) {
  if (value === null || value === undefined) {
    req.input(paramName, sql.NVarChar(sql.MAX), null);
    return;
  }
  if (dataType === 'date') {
    req.input(paramName, sql.Date, toSqlDateOrNull(value));
  } else if (dataType === 'datetime' || dataType === 'datetime2') {
    const d = new Date(value);
    req.input(paramName, sql.DateTime2, Number.isNaN(d.getTime()) ? null : d);
  } else if (['int', 'bigint', 'smallint', 'tinyint'].includes(dataType)) {
    const n = Number(value);
    req.input(paramName, sql.Int, Number.isFinite(n) ? Math.round(n) : null);
  } else if (['decimal', 'numeric', 'float', 'real'].includes(dataType)) {
    req.input(paramName, sql.Decimal(18, 4), toDecimalOrNull(value));
  } else {
    req.input(paramName, sql.NVarChar(sql.MAX), String(value));
  }
}

/**
 * Đồng bộ trực tiếp 1 bản ghi mẫu Lab vào bảng staging của Lab-View (Lab_* / Staging_Lab_*)
 */
async function upsertLabStagingRow(transactionOrPool, payload, ctx = {}, actorId = 1) {
  if (ctx.sheetKind === 'LEFTOVER') return null;

  const tables = await getLabStagingTables(transactionOrPool);
  if (tables.length === 0) return null;

  let matchedTable = null;
  let matchedStagingId = null;

  if (payload.Barcode || payload.VCM_ID) {
    for (const tbl of tables) {
      const meta = await getStagingTableColumnMap(transactionOrPool, tbl);
      const barcodeCol = meta.canonicalToActual.Barcode?.name;
      const vcmCol = meta.canonicalToActual.VCM_ID?.name;
      const idCol = meta.primaryIdCol || meta.actualCols.get('stagingid')?.name;
      if (!idCol || (!barcodeCol && !vcmCol)) continue;

      if (payload.Barcode && barcodeCol) {
        const found = await makeRequest(transactionOrPool)
          .input('Barcode', sql.NVarChar(150), payload.Barcode)
          .query(`
            SELECT TOP 1 [${idCol}] AS id
            FROM [dbo].[${tbl}]
            WHERE LTRIM(RTRIM(ISNULL([${barcodeCol}], ''))) = @Barcode
            ORDER BY [${idCol}] DESC;
          `);
        if (found.recordset?.[0]?.id != null) {
          matchedTable = tbl;
          matchedStagingId = found.recordset[0].id;
          break;
        }
      }

      if (!matchedTable && payload.VCM_ID && vcmCol) {
        const found = await makeRequest(transactionOrPool)
          .input('VCM_ID', sql.NVarChar(150), payload.VCM_ID)
          .query(`
            SELECT TOP 1 [${idCol}] AS id
            FROM [dbo].[${tbl}]
            WHERE LTRIM(RTRIM(ISNULL([${vcmCol}], ''))) = @VCM_ID
            ORDER BY [${idCol}] DESC;
          `);
        if (found.recordset?.[0]?.id != null) {
          matchedTable = tbl;
          matchedStagingId = found.recordset[0].id;
          break;
        }
      }
    }
  }

  const targetTable = matchedTable || pickTargetLabStagingTable(tables, payload, ctx);
  if (!targetTable) return null;

  const meta = await getStagingTableColumnMap(transactionOrPool, targetTable);
  const idCol = meta.primaryIdCol || meta.actualCols.get('stagingid')?.name;
  if (!idCol) return null;

  const fieldEntries = [];
  for (const field of LAB_17_COLUMNS) {
    const colInfo = meta.canonicalToActual[field];
    if (!colInfo) continue;
    const val = payload[field];
    if (val === undefined || val === null || val === '') continue;
    fieldEntries.push({
      field,
      colName: colInfo.name,
      dataType: colInfo.dataType,
      value: val,
    });
  }

  if (fieldEntries.length === 0) return null;

  if (matchedStagingId != null) {
    const req = makeRequest(transactionOrPool).input('StagingID', sql.BigInt, matchedStagingId);
    const setClauses = [];

    fieldEntries.forEach((entry, idx) => {
      const pName = `p_${idx}`;
      bindTypedInput(req, pName, entry.value, entry.dataType);
      setClauses.push(`[${entry.colName}] = @${pName}`);
    });

    if (meta.actualCols.has('updatedat')) {
      setClauses.push(`[${meta.actualCols.get('updatedat').name}] = SYSUTCDATETIME()`);
    }
    if (meta.actualCols.has('updatedby')) {
      req.input('UpdatedBy', sql.Int, actorId);
      setClauses.push(`[${meta.actualCols.get('updatedby').name}] = @UpdatedBy`);
    }

    await req.query(`
      UPDATE [dbo].[${targetTable}]
      SET ${setClauses.join(', ')}
      WHERE [${idCol}] = @StagingID;
    `);

    return { table: targetTable, stagingId: matchedStagingId, action: 'UPDATED' };
  }

  const req = makeRequest(transactionOrPool);
  const insertCols = [];
  const insertVals = [];

  fieldEntries.forEach((entry, idx) => {
    const pName = `p_${idx}`;
    bindTypedInput(req, pName, entry.value, entry.dataType);
    insertCols.push(`[${entry.colName}]`);
    insertVals.push(`@${pName}`);
  });

  if (meta.actualCols.has('createdby')) {
    req.input('CreatedBy', sql.Int, actorId);
    insertCols.push(`[${meta.actualCols.get('createdby').name}]`);
    insertVals.push('@CreatedBy');
  }
  if (meta.actualCols.has('createdat')) {
    insertCols.push(`[${meta.actualCols.get('createdat').name}]`);
    insertVals.push('SYSUTCDATETIME()');
  }

  const inserted = await req.query(`
    INSERT INTO [dbo].[${targetTable}] (${insertCols.join(', ')})
    OUTPUT INSERTED.[${idCol}] AS id
    VALUES (${insertVals.join(', ')});
  `);

  return {
    table: targetTable,
    stagingId: inserted.recordset?.[0]?.id ?? null,
    action: 'INSERTED',
  };
}

function detectLabSheetKind(sheetName = '', headerValues = []) {
  const normName = String(sheetName || '').trim().toLowerCase();
  const compactName = normName.replace(/[\s\-]+/g, '_');

  if (
    compactName.includes('leftover') ||
    compactName.includes('left_over') ||
    LEFTOVER_SHEET_NAMES.some((n) => n.toLowerCase() === compactName)
  ) {
    return 'LEFTOVER';
  }

  if (
    compactName.startsWith('lab_') ||
    LAB_SHEET_NAMES.some((n) => n.toLowerCase() === compactName || `lab_${n.toLowerCase()}` === compactName)
  ) {
    return 'LAB';
  }

  const normHeaders = (headerValues || []).map(normalizeHeaderKey).filter(Boolean);
  const hasLabSignature =
    (normHeaders.includes('barcode') || normHeaders.includes('vcm id')) &&
    (normHeaders.includes('sample type') ||
      normHeaders.includes('loại mẫu') ||
      normHeaders.includes('dri fa') ||
      normHeaders.includes('failure type') ||
      normHeaders.includes('loại lỗi'));

  if (!hasLabSignature) return null;

  const hasLeftOverVi =
    normHeaders.includes('loại mẫu') ||
    normHeaders.includes('loại lỗi') ||
    normHeaders.includes('tình trạng lỗi') ||
    normHeaders.includes('failure status');
  return hasLeftOverVi ? 'LEFTOVER' : 'LAB';
}

function detectLabColumnMap(headerRow) {
  const values = headerRow?.values || [];
  const colMap = {};
  for (let i = 1; i < values.length; i += 1) {
    const norm = normalizeHeaderKey(values[i]);
    if (!norm) continue;
    const matched = HEADER_LOOKUP.get(norm);
    if (matched) {
      colMap[i] = matched;
    }
  }
  return colMap;
}

function normalizeLabOrLeftOverRow(raw = {}, ctx = {}) {
  const normalizedRaw = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const mapped = HEADER_LOOKUP.get(normalizeHeaderKey(k));
    if (mapped && normalizedRaw[mapped] === undefined) {
      normalizedRaw[mapped] = v;
    }
  }

  const pick = (...keys) => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
        return raw[k];
      }
      if (normalizedRaw[k] !== undefined && normalizedRaw[k] !== null && String(normalizedRaw[k]).trim() !== '') {
        return normalizedRaw[k];
      }
    }
    return null;
  };

  const sheetKind =
    ctx.sheetKind ||
    (String(ctx.sourceKey || '').toLowerCase().startsWith('leftover_') ? 'LEFTOVER' : null);

  const today = new Date().toISOString().slice(0, 10);
  const rawReceived =
    pick('Received_Date', 'receivedDate', 'RequiredDate', 'requiredDate') ??
    ctx.receivedDate ??
    (sheetKind ? null : today);
  const receivedDate = toSqlDateOrNull(rawReceived);

  const barcode = cleanStrOrNull(pick('Barcode', 'barcode'));
  const vcmId = cleanStrOrNull(pick('VCM_ID', 'vcmId', 'vcm_id'));

  const refTag = ctx.refNo ? `[${ctx.refNo}]` : '';
  const sheetTag = ctx.sheetName && !ctx.refNo ? `[${ctx.sheetName}]` : '';
  const extraNote = cleanStrOrNull(pick('Note', 'note', 'Remark', 'remark')) ?? cleanStrOrNull(ctx.remark) ?? '';
  const note = [refTag || sheetTag, extraNote].filter(Boolean).join(' ') || null;

  const processStage =
    sheetKind === 'LEFTOVER'
      ? 'LEFTOVER'
      : cleanStrOrNull(pick('Process_Stage', 'processStage', 'process_step')) ??
        ctx.processStage ??
        'LAB_PICKING';

  return {
    Sample_Type: cleanStrOrNull(pick('Sample_Type', 'SampleType', 'sampleType')) ?? cleanStrOrNull(ctx.sampleType),
    Model: cleanStrOrNull(pick('Model', 'ModelName', 'modelName', 'model')) ?? cleanStrOrNull(ctx.model),
    Barcode: barcode,
    VCM_ID: vcmId,
    Config: cleanStrOrNull(pick('Config', 'config', 'config_name')) ?? cleanStrOrNull(ctx.config),
    Process_Stage: processStage,
    Failure_Type: cleanStrOrNull(pick('Failure_Type', 'failureType', 'FailureType')),
    Error_No: cleanStrOrNull(pick('Error_No', 'errorNo', 'ErrorNo')),
    Received_Date: receivedDate,
    Receiver:
      cleanStrOrNull(pick('Receiver', 'receiver', 'ReceiverName')) ??
      cleanStrOrNull(ctx.receiverName) ??
      cleanStrOrNull(ctx.requesterName),
    Analysis_Status:
      cleanStrOrNull(pick('Analysis_Status', 'analysisStatus', 'AnalysisStatus')) ?? 'PENDING',
    DRI_FA:
      cleanStrOrNull(pick('DRI_FA', 'driFa', 'DRI')) ??
      cleanStrOrNull(ctx.requesterName),
    Delivery_Date: toSqlDateOrNull(pick('Delivery_Date', 'deliveryDate', 'DeliveryDate') ?? ctx.deliveryDate),
    Time_Hour: cleanStrOrNull(pick('Time_Hour', 'timeHour', 'TimeHour')),
    Current_Symptom: cleanStrOrNull(pick('Current_Symptom', 'currentSymptom', 'Failure_Status', 'symptom')),
    Return_Date: toSqlDateOrNull(pick('Return_Date', 'returnDate', 'ReturnDate') ?? ctx.returnDate),
    Note: note,
  };
}

function buildLabRowPayload(raw = {}, ctx = {}) {
  return normalizeLabOrLeftOverRow(raw, ctx);
}

/**
 * Ghi hoặc cập nhật bản ghi mẫu Lab vào dbo.issues VÀ đồng bộ trực tiếp vào bảng staging Lab-View
 */
async function resolveLabProjectAndSourceKey(transaction, payload, meta = {}) {
  let projectId = null;
  const modelText = cleanStrOrNull(payload.Model);
  if (modelText) {
    try {
      const pRes = await makeRequest(transaction)
        .input('M', sql.NVarChar(150), modelText)
        .query(`
          SELECT TOP 1 ProjectId
          FROM dbo.Projects
          WHERE ProjectCode = @M OR ProjectName = @M
          ORDER BY ProjectId ASC;
        `);
      projectId = pRes.recordset?.[0]?.ProjectId ?? null;
    } catch (_) {}
  }

  let resolvedSourceKey = null;
  const rawKey = String(meta.sourceKey || meta.sheetName || '').trim().toLowerCase().replace(/[\s\-]+/g, '_');
  if (rawKey) {
    resolvedSourceKey = (rawKey.startsWith('lab_') || rawKey.startsWith('leftover_'))
      ? rawKey
      : (meta.sheetKind === 'LEFTOVER' ? `leftover_${rawKey}` : `lab_${rawKey}`);
  } else if (modelText) {
    const modelNorm = modelText.toLowerCase().replace(/[^a-z0-9]/g, '');
    const prefix = meta.sheetKind === 'LEFTOVER' ? 'leftover_' : 'lab_';
    const likePattern = meta.sheetKind === 'LEFTOVER' ? 'leftover[_]%' : 'lab[_]%';
    try {
      const srcRes = await makeRequest(transaction).query(`
        SELECT SourceKey FROM dbo.Staging_Sources WHERE LOWER(SourceKey) LIKE '${likePattern}' ORDER BY SourceKey DESC;
      `);
      const keys = (srcRes.recordset || []).map((r) => String(r.SourceKey).toLowerCase());
      resolvedSourceKey =
        keys.find((k) => k.slice(prefix.length).replace(/[^a-z0-9]/g, '') === modelNorm) ||
        keys.find((k) => k.slice(prefix.length).replace(/[^a-z0-9]/g, '').startsWith(modelNorm)) ||
        (meta.sheetKind === 'LEFTOVER' ? keys[0] || null : null);
    } catch (_) {}
  }

  if (!resolvedSourceKey) {
    resolvedSourceKey = meta.sheetKind === 'LEFTOVER' ? 'leftover_manual' : 'lab_pdx_extra';
  }
  return { projectId, resolvedSourceKey };
}

async function upsertLabSampleRecord(transaction, payload, createdBy = 1, meta = {}) {
  const sourceTable = meta.sourceTable || 'PickingRequests';
  const sourceStagingId = Number(meta.sourceStagingId || 0);
  const { projectId, resolvedSourceKey } = await resolveLabProjectAndSourceKey(transaction, payload, meta);
  // Theo kien truc ELT: Staging chi la vung dem Write-only tu Excel/BULK INSERT,
  // KHONG ghi nguoc tu Core ve bang Lab_* Staging.

  if (payload.Barcode || payload.VCM_ID) {
    const findReq = makeRequest(transaction);
    let whereMatch = '';
    if (payload.Barcode) {
      findReq.input('Barcode', sql.NVarChar(100), payload.Barcode);
      whereMatch = 'Barcode = @Barcode';
    } else {
      findReq.input('VCM_ID', sql.NVarChar(100), payload.VCM_ID);
      whereMatch = 'VCM_ID = @VCM_ID';
    }

    const groupFilterSql = meta.sheetKind === 'LEFTOVER'
      ? "AND LOWER(ISNULL(SourceKey, '')) LIKE 'leftover%'"
      : "AND LOWER(ISNULL(SourceKey, '')) NOT LIKE 'leftover%'";

    const existing = await findReq.query(`
      SELECT TOP 1
        issue_id,
        Failure_Type,
        Error_No,
        Time_Hour,
        Current_Symptom,
        Delivery_Date,
        Return_Date,
        note
      FROM dbo.issues
      WHERE ${whereMatch}
        ${groupFilterSql}
      ORDER BY issue_id DESC;
    `);

    if (existing.recordset && existing.recordset.length > 0) {
      const curr = existing.recordset[0];
      const issueId = curr.issue_id;
      const rawTimeHour = payload.Time_Hour ?? curr.Time_Hour ?? null;
      const safeTimeHour =
        rawTimeHour !== null && rawTimeHour !== undefined && String(rawTimeHour).trim() !== ''
          ? String(rawTimeHour).trim()
          : null;

      await makeRequest(transaction)
        .input('issue_id', sql.BigInt, issueId)
        .input('Sample_Type', sql.NVarChar(100), payload.Sample_Type)
        .input('Model', sql.NVarChar(150), payload.Model)
        .input('Barcode', sql.NVarChar(100), payload.Barcode)
        .input('VCM_ID', sql.NVarChar(100), payload.VCM_ID)
        .input('Config', sql.NVarChar(200), payload.Config)
        .input('Process_Stage', sql.NVarChar(100), payload.Process_Stage)
        .input('Failure_Type', sql.NVarChar(100), payload.Failure_Type ?? curr.Failure_Type ?? null)
        .input('Error_No', sql.NVarChar(100), payload.Error_No ?? curr.Error_No ?? null)
        .input('Received_Date', sql.Date, payload.Received_Date)
        .input('Receiver', sql.NVarChar(150), payload.Receiver)
        .input('Analysis_Status', sql.NVarChar(50), payload.Analysis_Status)
        .input('DRI_FA', sql.NVarChar(150), payload.DRI_FA)
        .input('Delivery_Date', sql.Date, payload.Delivery_Date ?? curr.Delivery_Date ?? null)
        .input('Time_Hour', sql.NVarChar(50), safeTimeHour)
        .input('Current_Symptom', sql.NVarChar(sql.MAX), payload.Current_Symptom ?? curr.Current_Symptom ?? null)
        .input('Return_Date', sql.Date, payload.Return_Date ?? curr.Return_Date ?? null)
        .input('note', sql.NVarChar(sql.MAX), payload.Note ?? curr.note ?? null)
        .input('SourceKey', sql.NVarChar(50), resolvedSourceKey)
        .query(`
          UPDATE dbo.issues
          SET Sample_Type = COALESCE(@Sample_Type, Sample_Type),
              Model = COALESCE(@Model, Model),
              Barcode = COALESCE(@Barcode, Barcode),
              VCM_ID = COALESCE(@VCM_ID, VCM_ID),
              Config = COALESCE(@Config, Config),
              Process_Stage = COALESCE(@Process_Stage, Process_Stage),
              Failure_Type = @Failure_Type,
              Error_No = @Error_No,
              Received_Date = COALESCE(@Received_Date, Received_Date),
              Receiver = COALESCE(@Receiver, Receiver),
              Analysis_Status = COALESCE(@Analysis_Status, Analysis_Status),
              DRI_FA = COALESCE(@DRI_FA, DRI_FA),
              Delivery_Date = @Delivery_Date,
              Time_Hour = @Time_Hour,
              Current_Symptom = @Current_Symptom,
              Return_Date = @Return_Date,
              note = COALESCE(@note, note),
              SourceKey = COALESCE(SourceKey, @SourceKey),
              updated_at = SYSUTCDATETIME()
          WHERE issue_id = @issue_id;
        `);

      return issueId;
    }
  }

  const label = payload.Barcode || payload.VCM_ID || payload.Model || 'Mẫu Lab';
  const symptomText =
    payload.Current_Symptom || payload.Note || `Tiếp nhận mẫu Lab: ${label}`;
  const safeInsertTimeHour =
    payload.Time_Hour !== null && payload.Time_Hour !== undefined && String(payload.Time_Hour).trim() !== ''
      ? String(payload.Time_Hour).trim()
      : null;

  const inserted = await makeRequest(transaction)
    .input('category_id', sql.Int, null)
    .input('ProjectId', sql.Int, projectId)
    .input('BuildCode', sql.NVarChar(100), cleanStrOrNull(payload.BuildCode ?? meta.buildCode))
    .input('Sample_Type', sql.NVarChar(100), payload.Sample_Type)
    .input('Barcode', sql.NVarChar(100), payload.Barcode)
    .input('VCM_ID', sql.NVarChar(100), payload.VCM_ID)
    .input('Config', sql.NVarChar(200), payload.Config)
    .input('Process_Stage', sql.NVarChar(100), payload.Process_Stage)
    .input('Error_No', sql.NVarChar(100), payload.Error_No)
    .input('DRI_FA', sql.NVarChar(150), payload.DRI_FA)
    .input('Received_Date', sql.Date, payload.Received_Date)
    .input('Delivery_Date', sql.Date, payload.Delivery_Date)
    .input('Return_Date', sql.Date, payload.Return_Date)
    .input('symptom', sql.NVarChar(sql.MAX), symptomText)
    .input('root_cause', sql.NVarChar(sql.MAX), null)
    .input('solution', sql.NVarChar(sql.MAX), null)
    .input('status', sql.NVarChar(50), 'OPEN')
    .input('note', sql.NVarChar(sql.MAX), payload.Note)
    .input('SourceTable', sql.NVarChar(100), sourceTable)
    .input('SourceStagingID', sql.BigInt, sourceStagingId)
    .input('SourceKey', sql.NVarChar(50), resolvedSourceKey)
    .input('Model', sql.NVarChar(150), payload.Model)
    .input('Analysis_Status', sql.NVarChar(50), payload.Analysis_Status)
    .input('Failure_Type', sql.NVarChar(100), payload.Failure_Type)
    .input('Receiver', sql.NVarChar(150), payload.Receiver)
    .input('Time_Hour', sql.NVarChar(50), safeInsertTimeHour)
    .input('Current_Symptom', sql.NVarChar(sql.MAX), payload.Current_Symptom)
    .query(`
      INSERT INTO dbo.issues (
        category_id, ProjectId, BuildCode, Sample_Type, Barcode, VCM_ID, Config,
        Process_Stage, Error_No, DRI_FA, Received_Date, Delivery_Date, Return_Date,
        symptom, root_cause, solution, status, note, SourceTable, SourceStagingID, SourceKey,
        CreatedAt, Model, Analysis_Status, Failure_Type, Receiver, Time_Hour,
        Current_Symptom, updated_at
      )
      OUTPUT INSERTED.issue_id
      VALUES (
        @category_id, @ProjectId, @BuildCode, @Sample_Type, @Barcode, @VCM_ID, @Config,
        @Process_Stage, @Error_No, @DRI_FA, @Received_Date, @Delivery_Date, @Return_Date,
        @symptom, @root_cause, @solution, @status, @note, @SourceTable, @SourceStagingID, @SourceKey,
        SYSUTCDATETIME(), @Model, @Analysis_Status, @Failure_Type, @Receiver, @Time_Hour,
        @Current_Symptom, SYSUTCDATETIME()
      );
    `);

  return inserted.recordset[0].issue_id;
}

async function syncItemsToLab(transactionOrPool, items, ctx = {}, actorId = 1) {
  const syncedIds = [];

  for (const item of items || []) {
    const qty = Number(item.Quantity ?? item.quantity ?? 1);
    const hasBarcode = Boolean(String(item.Barcode ?? item.barcode ?? '').trim());
    const expandCount = !hasBarcode && Number.isInteger(qty) && qty > 1 && qty <= 50 ? qty : 1;

    for (let k = 0; k < expandCount; k += 1) {
      const payload = buildLabRowPayload(item, ctx);
      const hasAnyLabField =
        payload.Barcode ||
        payload.VCM_ID ||
        payload.Model ||
        payload.Sample_Type ||
        payload.Current_Symptom ||
        payload.Failure_Type;
      if (!hasAnyLabField) continue;
      const issueId = await upsertLabSampleRecord(transactionOrPool, payload, actorId, ctx);
      if (issueId) syncedIds.push(issueId);
    }
  }

  return syncedIds;
}

async function syncStagingLabRowsToIssues(pool, sourceKey, rows = [], actorId = 1) {
  const kind = detectLabSheetKind(String(sourceKey || ''));
  if (!kind) return [];

  return syncItemsToLab(
    pool,
    rows,
    {
      sourceKey: String(sourceKey || '').toLowerCase(),
      sheetKind: kind,
      sheetName: sourceKey,
      processStage: kind === 'LEFTOVER' ? 'LEFTOVER' : undefined,
      skipStagingSync: true,
    },
    actorId
  );
}

async function syncLabSheetRowsToIssues(pool, sheetName, rows = [], ctx = {}, actorId = 1) {
  const kind = ctx.sheetKind || detectLabSheetKind(String(sheetName || ''));
  if (!kind) return [];

  return syncItemsToLab(
    pool,
    rows,
    {
      sourceKey: String(sheetName || ''),
      sheetKind: kind,
      sheetName: String(sheetName || ''),
      processStage: kind === 'LEFTOVER' ? 'LEFTOVER' : ctx.processStage,
      skipStagingSync: true,
    },
    actorId
  );
}

module.exports = {
  LAB_17_COLUMNS,
  LAB_SHEET_NAMES,
  LEFTOVER_SHEET_NAMES,
  LAB_HEADER_VARIANTS,
  normalizeHeaderKey,
  toSqlDateOrNull,
  toDecimalOrNull,
  detectLabSheetKind,
  classifyLabOrLeftoverSheet: detectLabSheetKind,
  detectLabColumnMap,
  normalizeLabOrLeftOverRow,
  buildLabRowPayload,
  upsertLabStagingRow,
  upsertLabSampleRecord,
  syncItemsToLab,
  syncStagingLabRowsToIssues,
  syncLabSheetRowsToIssues,
};