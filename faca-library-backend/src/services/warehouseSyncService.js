// services/warehouseSyncService.js
// Chuẩn hóa đọc theo header name (không fix cứng index cột) và đồng bộ 4 nhóm sheet Kho
// vào dbo.InventoryLots + dbo.InventoryTransactions.
const { sql } = require('../config/db');
const {
  normalizeHeaderKey: normHeader,
  toSqlDateOrNull,
  toDecimalOrNull,
  cleanStrOrNull,
} = require('../utils/dataFormatters');

const cleanStr = (val, maxLen = 255) => cleanStrOrNull(val, maxLen);

const PROJECT_SHEETS = [
  'ATW',
  'CHS',
  'CLO27',
  'PDX27',
  'PSM27',
  'RENO27',
  'SBN27',
  'SC_A_27',
];
const PROJECT_SOURCE_KEYS = ['atw', 'chs', 'clo27', 'pdx27', 'psm27', 'reno27', 'sbn27', 'sca27'];

const HTCC_SHEETS = ['HTCC_SMT', 'HTCC-SMT', 'NVL_HTCC_SMT', 'HTCC'];
const HTCC_SOURCE_KEYS = ['htcc'];

const NVL_UNPIVOT_SHEETS = ['SMT27', 'CAP', 'TRAY', 'NVL_SMT27', 'NVL_CAP', 'NVL_TRAY'];
const NVL_UNPIVOT_SOURCE_KEYS = ['smt', 'cap', 'tray'];

const SPARE_PART_SHEETS = ['SPARE_PART', 'SPAREPART'];
const SPARE_PART_SOURCE_KEYS = ['sparepart'];

const WAREHOUSE_HEADER_VARIANTS = {
  ProjectName: ['Model', 'Dự án', 'Du an', 'Project', 'ProjectName'],
  BuildCode: ['Build', 'BuildCode'],
  ReceiveDate: [
    'Received_Date',
    'Received (Date)',
    'Received Date',
    'ReceiveDate',
    'Receiving_Date',
    'Receiving Date',
    'Change_Date',
    'Change Date',
  ],
  MaterialName: ['Material', 'MaterialName', 'Tên NVL', 'Ten NVL', 'Part_No', 'Part No', 'PartNo'],
  PartNo: ['Part_No', 'Part No', 'PartNo'],
  VendorName: ['Vendor', 'VendorName', 'Nhà cung cấp', 'Nha cung cap'],
  Description: ['Description', 'Mô tả', 'Mo ta', 'Fabrication_Name', 'Fabrication Name'],
  Config: ['Config'],
  LotCode: ['Lot_ID', 'Lot ID', 'LotCode', 'Mã Lot', 'Ma Lot', 'NO_ID', 'NO ID'],
  PoNo: ['Po_No', 'PO No', 'PO'],
  ShipmentQty: ['Shipment_Qty', 'Shipment Qty', 'ShipmentQty', 'Số lượng nhập', 'So luong nhap', 'Qty'],
  IQAScrapQty: ['IQA_Scrap', 'IQA Scrap', 'IQAScrapQty'],
  StockQty: [
    'Qty_Ton_Kho',
    'Qty Tồn Kho',
    'Qty Ton Kho',
    'Ton_Kho',
    'Tồn Kho',
    'Tồn kho',
    'Ton Kho',
    'StockQty',
    'Tong_Qty_Ton',
    'Tong_ton',
  ],
  BillNo: ['Bill', 'BillNo', 'BL', 'B/L'],
  InvoiceNo: ['IV', 'I/V', 'InvoiceNo', 'Invoice'],
  DRI: ['DRI', 'RnD', 'R&D', 'Ma_NV', 'Mã NV', 'Receiver'],
  EmployeeCode: ['Ma_NV', 'Mã NV', 'EmployeeCode'],
  Receiver: ['Receiver', 'Người nhận'],
  OutputDate: ['Output_Date', 'Output Date', 'Output_date'],
  Remark: ['Ghi_Chu', 'Ghi chú', 'Ghi chu', 'Remark', 'Special_Note', 'Note'],
};

/**
 * Xác định nhóm sheet Kho:
 * - 'PROJECT' (8 dự án)
 * - 'HTCC_SMT' (map RnD = DRI)
 * - 'NVL_UNPIVOT' (SMT27, Cap, Tray: unpivot 7-8 cụm Date/DRI/Qty)
 * - 'SPARE_PART' (Spare_Part)
 * - null nếu không thuộc 4 nhóm trên
 */
function detectWarehouseGroup(sheetNameOrSourceKey = '') {
  const raw = String(sheetNameOrSourceKey || '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase().replace(/[\s\-]+/g, '_');
  const lower = raw.toLowerCase().replace(/[\s\-]+/g, '_');

  if (PROJECT_SOURCE_KEYS.includes(lower) || PROJECT_SHEETS.includes(upper)) return 'PROJECT';
  if (HTCC_SOURCE_KEYS.includes(lower) || HTCC_SHEETS.includes(upper)) return 'HTCC_SMT';
  if (NVL_UNPIVOT_SOURCE_KEYS.includes(lower) || NVL_UNPIVOT_SHEETS.includes(upper)) return 'NVL_UNPIVOT';
  if (SPARE_PART_SOURCE_KEYS.includes(lower) || SPARE_PART_SHEETS.includes(upper)) return 'SPARE_PART';

  // Partial match cho tên sheet có hậu tố/tiền tố
  if (upper.includes('HTCC')) return 'HTCC_SMT';
  if (upper.includes('SPARE')) return 'SPARE_PART';
  if (upper.includes('SMT27') || upper === 'CAP' || upper === 'TRAY') return 'NVL_UNPIVOT';
  if (PROJECT_SHEETS.some((p) => upper === p || upper.startsWith(`${p}_`))) return 'PROJECT';

  return null;
}

/**
 * Build header lookup map (exact normalized header -> canonical field).
 */
const WAREHOUSE_HEADER_LOOKUP = (() => {
  const m = new Map();
  for (const [field, variants] of Object.entries(WAREHOUSE_HEADER_VARIANTS)) {
    for (const v of variants) {
      m.set(normHeader(v), field);
    }
  }
  return m;
})();

/**
 * Đọc header row của Excel theo tên cột (không fix cứng index).
 * Đồng thời phát hiện các cụm cột lặp Xuat_1..8 (Date, DRI, Qty) cho nhóm NVL_UNPIVOT.
 */
function detectWarehouseColumnMap(headerRow, group) {
  const values = headerRow?.values || [];
  const fieldCols = {}; // { fieldName: colIdx }
  const numberedGroups = {}; // { 1..8: { dateCol, driCol, qtyCol } }
  const repeatedTriplets = []; // fallback cho header lặp "Date", "DRI", "Qty"

  let currentTriplet = null;

  for (let i = 1; i < values.length; i += 1) {
    const rawText = values[i];
    const norm = normHeader(rawText);
    if (!norm) continue;

    // 1. Kiểm tra cụm Xuat_k_Date / Xuat_k_DRI / Xuat_k_Qty (k = 1..8)
    const xuatMatch = norm.match(/^(?:xuat|xuất)\s*(\d+)\s*(date|dri|qty|note)$/);
    if (xuatMatch) {
      const idx = Number(xuatMatch[1]);
      const kind = xuatMatch[2];
      if (!numberedGroups[idx]) numberedGroups[idx] = {};
      if (kind === 'date') numberedGroups[idx].dateCol = i;
      else if (kind === 'dri') numberedGroups[idx].driCol = i;
      else if (kind === 'qty') numberedGroups[idx].qtyCol = i;
      else if (kind === 'note') numberedGroups[idx].noteCol = i;
      continue;
    }

    // 2. Nếu là nhóm NVL_UNPIVOT và gặp cột lặp "Date", "DRI", "Qty" sau cột cơ bản
    if (group === 'NVL_UNPIVOT' && (norm === 'date' || norm === 'ngay xuat' || norm === 'ngày xuất')) {
      currentTriplet = { dateCol: i };
      repeatedTriplets.push(currentTriplet);
      continue;
    }
    if (group === 'NVL_UNPIVOT' && currentTriplet && (norm === 'dri' || norm === 'nguoi nhan') && !currentTriplet.driCol) {
      currentTriplet.driCol = i;
      continue;
    }
    if (group === 'NVL_UNPIVOT' && currentTriplet && (norm === 'qty' || norm === 'so luong') && !currentTriplet.qtyCol) {
      currentTriplet.qtyCol = i;
      currentTriplet = null;
      continue;
    }

    // 3. Map các cột chuẩn theo tên header
    const mapped = WAREHOUSE_HEADER_LOOKUP.get(norm);
    if (mapped && fieldCols[mapped] === undefined) {
      fieldCols[mapped] = i;
    }
  }

  // Gộp numberedGroups (1..8) và repeatedTriplets thành mảng outGroups
  const outGroups = [];
  const sortedKeys = Object.keys(numberedGroups)
    .map(Number)
    .sort((a, b) => a - b);
  for (const k of sortedKeys) {
    outGroups.push({ seq: k, ...numberedGroups[k] });
  }
  if (outGroups.length === 0 && repeatedTriplets.length > 0) {
    repeatedTriplets.forEach((t, idx) => {
      outGroups.push({ seq: idx + 1, ...t });
    });
  }

  return { fieldCols, outGroups };
}

/**
 * Chuẩn hóa 1 dòng (từ Excel row + colMap, hoặc từ staging JSON object) thành:
 * { lotPayload, outTransactions }
 */
function normalizeWarehouseRow(rawOrValues, { group, sheetName, colMap, rowIndex } = {}) {
  let obj = {};
  const outTransactions = [];

  if (Array.isArray(rawOrValues) && colMap) {
    const { fieldCols = {}, outGroups = [] } = colMap;
    for (const [field, colIdx] of Object.entries(fieldCols)) {
      obj[field] = rawOrValues[colIdx];
    }

    // Unpivot các cụm Date, DRI, Qty (chỉ lấy Qty > 0)
    for (const g of outGroups) {
      const qty = toDecimalOrNull(g.qtyCol ? rawOrValues[g.qtyCol] : null);
      if (qty !== null && qty > 0) {
        outTransactions.push({
          seq: g.seq,
          date: toSqlDateOrNull(g.dateCol ? rawOrValues[g.dateCol] : null),
          dri: cleanStr(g.driCol ? rawOrValues[g.driCol] : null, 150),
          qty,
          note: cleanStr(g.noteCol ? rawOrValues[g.noteCol] : null, 255),
        });
      }
    }
  } else if (rawOrValues && typeof rawOrValues === 'object') {
    // Đọc từ JSON object (staging table hoặc API) theo tên cột
    for (const [k, v] of Object.entries(rawOrValues)) {
      const mapped = WAREHOUSE_HEADER_LOOKUP.get(normHeader(k));
      if (mapped && (obj[mapped] === undefined || obj[mapped] === null || obj[mapped] === '')) {
        obj[mapped] = v;
      }
    }
    // Hỗ trợ RnD tường minh cho HTCC_SMT
    if (group === 'HTCC_SMT' && (rawOrValues.RnD !== undefined || rawOrValues['R&D'] !== undefined)) {
      obj.DRI = rawOrValues.RnD ?? rawOrValues['R&D'] ?? obj.DRI;
    }
    // Hỗ trợ Part_No / BL / Invoice / Receiving_Date / Ton_Kho cho Spare_Part
    if (group === 'SPARE_PART') {
      obj.MaterialName = rawOrValues.Part_No ?? rawOrValues['Part No'] ?? obj.MaterialName ?? obj.PartNo;
      obj.BillNo = rawOrValues.BL ?? rawOrValues['B/L'] ?? obj.BillNo;
      obj.InvoiceNo = rawOrValues.Invoice ?? obj.InvoiceNo;
      obj.ReceiveDate = rawOrValues.Receiving_Date ?? rawOrValues['Receiving Date'] ?? obj.ReceiveDate;
      obj.StockQty = rawOrValues.Ton_Kho ?? rawOrValues['Tồn kho'] ?? obj.StockQty;
    }

    // Unpivot Xuat_1..8 từ object staging
    for (let k = 1; k <= 8; k += 1) {
      const qty = toDecimalOrNull(rawOrValues[`Xuat_${k}_Qty`]);
      if (qty !== null && qty > 0) {
        outTransactions.push({
          seq: k,
          date: toSqlDateOrNull(rawOrValues[`Xuat_${k}_Date`] ?? rawOrValues.Output_date ?? rawOrValues.Output_Date),
          dri: cleanStr(rawOrValues[`Xuat_${k}_DRI`], 150),
          qty,
          note: cleanStr(rawOrValues[`Xuat_${k}_Note`], 255),
        });
      }
    }
  }

  const projectName =
    cleanStr(obj.ProjectName, 255) ||
    (group === 'SPARE_PART' ? 'SPARE_PART' : cleanStr(sheetName, 255));
  const materialName =
    cleanStr(obj.MaterialName, 255) ||
    cleanStr(obj.PartNo, 255) ||
    cleanStr(obj.Description, 255);
  const buildCode = cleanStr(obj.BuildCode, 255);
  const vendorName = cleanStr(obj.VendorName, 255);
  const billNo = cleanStr(obj.BillNo, 100);
  const invoiceNo = cleanStr(obj.InvoiceNo, 100);
  const poNo = cleanStr(obj.PoNo, 100);
  const lotCode =
    cleanStr(obj.LotCode, 100) ||
    cleanStr(obj.PartNo, 100) ||
    (materialName ? `${cleanStr(sheetName, 20) || 'WH'}-${materialName}-${billNo || poNo || rowIndex || 1}`.slice(0, 100) : null);

  const shipmentQty = toDecimalOrNull(obj.ShipmentQty) ?? 0;
  const iqaScrapQty = toDecimalOrNull(obj.IQAScrapQty) ?? 0;
  const stockQty = toDecimalOrNull(obj.StockQty) ?? shipmentQty;

  const rawKey = String(sheetName || '').trim().toLowerCase().replace(/[\s\-]+/g, '_');
  const resolvedSourceKey =
    group === 'HTCC_SMT' ? 'htcc'
      : group === 'SPARE_PART' ? 'sparepart'
      : rawKey.includes('smt27') || rawKey === 'smt' ? 'smt'
      : rawKey.includes('cap') ? 'cap'
      : rawKey.includes('tray') ? 'tray'
      : rawKey.replace(/^staging_/, '').replace('sc_a_27', 'sca27') || 'nvl';
  const resolvedItemCategory =
    group === 'HTCC_SMT' ? 'HTCC'
      : group === 'SPARE_PART' ? 'SPARE_PART'
      : resolvedSourceKey === 'cap' ? 'CAP'
      : resolvedSourceKey === 'tray' ? 'TRAY'
      : resolvedSourceKey === 'smt' ? 'SMT'
      : 'NVL';

  const lotPayload = {
    projectName,
    buildCode,
    materialName,
    vendorName,
    description: cleanStr(obj.Description, 500),
    config: cleanStr(obj.Config, 255),
    lotCode,
    receiveDate: toSqlDateOrNull(obj.ReceiveDate),
    shipmentQty,
    iqaScrapQty,
    stockQty,
    billNo,
    invoiceNo,
    dri: cleanStr(obj.DRI, 150),
    remark: cleanStr(obj.Remark, 500),
    itemCategory: resolvedItemCategory,
    sourceKey: resolvedSourceKey,
    sourceTable: cleanStr(sheetName, 100),
    sourceStagingId: rawOrValues?.StagingID ? Number(rawOrValues.StagingID) : null,
  };

  return { lotPayload, outTransactions };
}

/**
 * Helper tìm hoặc tạo Master Data (Project, Build, Material, Vendor) trong transaction.
 */
async function ensureMasterIds(transaction, { projectName, buildCode, materialName, vendorName }) {
  let projectId = null;
  if (projectName) {
    const pRes = await new sql.Request(transaction)
      .input('Name', sql.NVarChar(255), projectName)
      .query(`SELECT TOP 1 ProjectId FROM dbo.Projects WHERE ProjectCode = @Name OR ProjectName = @Name;`);
    if (pRes.recordset.length > 0) {
      projectId = pRes.recordset[0].ProjectId;
    } else {
      const pIns = await new sql.Request(transaction)
        .input('Code', sql.NVarChar(100), projectName.slice(0, 100))
        .input('Name', sql.NVarChar(255), projectName)
        .query(`
          INSERT INTO dbo.Projects (ProjectCode, ProjectName)
          VALUES (@Code, @Name);
          SELECT CAST(SCOPE_IDENTITY() AS INT) AS ProjectId;
        `);
      projectId = pIns.recordset[0].ProjectId;
    }
  } else {
    const pFallback = await new sql.Request(transaction).query(`SELECT TOP 1 ProjectId FROM dbo.Projects ORDER BY ProjectId ASC;`);
    projectId = pFallback.recordset?.[0]?.ProjectId || null;
  }

  let buildId = null;
  if (buildCode && projectId) {
    const bRes = await new sql.Request(transaction)
      .input('Code', sql.NVarChar(100), buildCode.slice(0, 100))
      .input('ProjectId', sql.Int, projectId)
      .query(`SELECT TOP 1 BuildId FROM dbo.Builds WHERE BuildCode = @Code AND ProjectId = @ProjectId;`);
    if (bRes.recordset.length > 0) {
      buildId = bRes.recordset[0].BuildId;
    } else {
      const bIns = await new sql.Request(transaction)
        .input('Code', sql.NVarChar(100), buildCode.slice(0, 100))
        .input('ProjectId', sql.Int, projectId)
        .query(`
          INSERT INTO dbo.Builds (BuildCode, ProjectId)
          VALUES (@Code, @ProjectId);
          SELECT CAST(SCOPE_IDENTITY() AS INT) AS BuildId;
        `);
      buildId = bIns.recordset[0].BuildId;
    }
  }

  let materialId = null;
  if (materialName) {
    const mRes = await new sql.Request(transaction)
      .input('Name', sql.NVarChar(255), materialName)
      .query(`SELECT TOP 1 MaterialID FROM dbo.Materials WHERE MaterialName = @Name;`);
    if (mRes.recordset.length > 0) {
      materialId = mRes.recordset[0].MaterialID;
    } else {
      const mIns = await new sql.Request(transaction)
        .input('Name', sql.NVarChar(255), materialName)
        .query(`
          INSERT INTO dbo.Materials (MaterialName)
          VALUES (@Name);
          SELECT CAST(SCOPE_IDENTITY() AS INT) AS MaterialID;
        `);
      materialId = mIns.recordset[0].MaterialID;
    }
  }

  let vendorId = null;
  if (vendorName) {
    const vRes = await new sql.Request(transaction)
      .input('Name', sql.NVarChar(255), vendorName)
      .query(`SELECT TOP 1 VendorId FROM dbo.Vendors WHERE VendorName = @Name;`);
    if (vRes.recordset.length > 0) {
      vendorId = vRes.recordset[0].VendorId;
    } else {
      const vIns = await new sql.Request(transaction)
        .input('Name', sql.NVarChar(255), vendorName)
        .query(`
          INSERT INTO dbo.Vendors (VendorName)
          VALUES (@Name);
          SELECT CAST(SCOPE_IDENTITY() AS INT) AS VendorId;
        `);
      vendorId = vIns.recordset[0].VendorId;
    }
  }

  return { projectId, buildId, materialId, vendorId };
}

/**
 * Upsert 1 lô vào dbo.InventoryLots và ghi các dòng OUT unpivot vào dbo.InventoryTransactions.
 */
async function upsertWarehouseLotAndTransactions(transaction, { lotPayload, outTransactions = [] }, actorId = 1) {
  if (!lotPayload.materialName || !lotPayload.lotCode) return null;

  const { projectId, buildId, materialId, vendorId } = await ensureMasterIds(transaction, lotPayload);
  if (!projectId || !materialId) return null;

  const existing = await new sql.Request(transaction)
    .input('LotCode', sql.NVarChar(100), lotPayload.lotCode)
    .input('MaterialID', sql.Int, materialId)
    .query(`
      SELECT TOP 1 LotRecordId, StockQty
      FROM dbo.InventoryLots
      WHERE Lot_ID = @LotCode AND MaterialID = @MaterialID
      ORDER BY LotRecordId DESC;
    `);

  let lotRecordId;
  if (existing.recordset.length > 0) {
    lotRecordId = existing.recordset[0].LotRecordId;
    await new sql.Request(transaction)
      .input('LotRecordId', sql.Int, lotRecordId)
      .input('ProjectId', sql.Int, projectId)
      .input('BuildId', sql.Int, buildId)
      .input('VendorId', sql.Int, vendorId)
      .input('Config', sql.NVarChar(255), lotPayload.config)
      .input('ReceivedDate', sql.Date, lotPayload.receiveDate || new Date().toISOString().slice(0, 10))
      .input('ShipmentQty', sql.Decimal(18, 4), lotPayload.shipmentQty)
      .input('IQAScrapQty', sql.Decimal(18, 4), lotPayload.iqaScrapQty)
      .input('StockQty', sql.Decimal(18, 4), lotPayload.stockQty)
      .input('BillNo', sql.NVarChar(100), lotPayload.billNo)
      .input('InvoiceNo', sql.NVarChar(100), lotPayload.invoiceNo)
      .input('SourceTable', sql.NVarChar(100), lotPayload.sourceTable)
      .input('SourceStagingID', sql.BigInt, lotPayload.sourceStagingId)
      .input('SourceKey', sql.NVarChar(50), lotPayload.sourceKey)
      .input('ItemCategory', sql.VarChar(30), lotPayload.itemCategory)
      .query(`
        UPDATE dbo.InventoryLots
        SET ProjectId = COALESCE(@ProjectId, ProjectId),
            BuildId = COALESCE(@BuildId, BuildId),
            VendorId = COALESCE(@VendorId, VendorId),
            Config = COALESCE(@Config, Config),
            ReceivedDate = COALESCE(@ReceivedDate, ReceivedDate),
            ShipmentQty = @ShipmentQty,
            IQAScrapQty = @IQAScrapQty,
            StockQty = @StockQty,
            BillNo = COALESCE(@BillNo, BillNo),
            InvoiceNo = COALESCE(@InvoiceNo, InvoiceNo),
            ItemCategory = COALESCE(@ItemCategory, ItemCategory),
            SourceTable = COALESCE(@SourceTable, SourceTable),
            SourceStagingID = COALESCE(@SourceStagingID, SourceStagingID),
            SourceKey = COALESCE(@SourceKey, SourceKey),
            UpdatedAt = SYSUTCDATETIME()
        WHERE LotRecordId = @LotRecordId;
      `);
  } else {
    const ins = await new sql.Request(transaction)
      .input('Lot_ID', sql.NVarChar(100), lotPayload.lotCode)
      .input('ProjectId', sql.Int, projectId)
      .input('BuildId', sql.Int, buildId)
      .input('MaterialID', sql.Int, materialId)
      .input('VendorId', sql.Int, vendorId)
      .input('Config', sql.NVarChar(255), lotPayload.config)
      .input('ReceivedDate', sql.Date, lotPayload.receiveDate || new Date().toISOString().slice(0, 10))
      .input('ShipmentQty', sql.Decimal(18, 4), lotPayload.shipmentQty)
      .input('IQAScrapQty', sql.Decimal(18, 4), lotPayload.iqaScrapQty)
      .input('StockQty', sql.Decimal(18, 4), lotPayload.stockQty)
      .input('BillNo', sql.NVarChar(100), lotPayload.billNo)
      .input('InvoiceNo', sql.NVarChar(100), lotPayload.invoiceNo)
      .input('ItemCategory', sql.VarChar(30), lotPayload.itemCategory)
      .input('SourceTable', sql.NVarChar(100), lotPayload.sourceTable)
      .input('SourceStagingID', sql.BigInt, lotPayload.sourceStagingId)
      .input('SourceKey', sql.NVarChar(50), lotPayload.sourceKey)
      .query(`
        INSERT INTO dbo.InventoryLots (
          Lot_ID, ProjectId, BuildId, MaterialID, VendorId, Config,
          ReceivedDate, ShipmentQty, IQAScrapQty, StockQty,
          BillNo, InvoiceNo, ItemCategory, SourceTable, SourceStagingID, SourceKey
        )
        VALUES (
          @Lot_ID, @ProjectId, @BuildId, @MaterialID, @VendorId, @Config,
          @ReceivedDate, @ShipmentQty, @IQAScrapQty, @StockQty,
          @BillNo, @InvoiceNo, @ItemCategory, @SourceTable, @SourceStagingID, @SourceKey
        );
        SELECT CAST(SCOPE_IDENTITY() AS BIGINT) AS LotRecordId;
      `);
    lotRecordId = ins.recordset[0].LotRecordId;
  }

  // Ghi các dòng OUT unpivot từ SMT27/Cap/Tray/Spare_Part vào dbo.InventoryTransactions
  let transactionsInserted = 0;
  for (const tx of outTransactions) {
    const refNo = `${lotPayload.sourceTable || 'WH'}-${lotPayload.lotCode}-OUT${tx.seq}`.slice(0, 60);
    const dupCheck = await new sql.Request(transaction)
      .input('LotRecordId', sql.BigInt, lotRecordId)
      .input('ReferenceNo', sql.NVarChar(60), refNo)
      .query(`
        SELECT TOP 1 TransactionID
        FROM dbo.InventoryTransactions
        WHERE LotRecordId = @LotRecordId AND ReferenceNo = @ReferenceNo;
      `);
    if (dupCheck.recordset.length > 0) continue;

    const noteParts = [
      tx.dri ? `DRI: ${tx.dri}` : null,
      tx.note || null,
      lotPayload.sourceTable ? `[${lotPayload.sourceTable}]` : null,
    ].filter(Boolean);

    await new sql.Request(transaction)
      .input('LotRecordId', sql.BigInt, lotRecordId)
      .input('TransactionType', sql.VarChar(20), 'OUTBOUND')
      .input('TransactionDate', sql.Date, tx.date || lotPayload.receiveDate || new Date().toISOString().slice(0, 10))
      .input('Quantity', sql.Int, Math.round(tx.qty))
      .input('EmployeeID', sql.Int, actorId || 1)
      .input('DRI_Name', sql.NVarChar(100), tx.dri ? String(tx.dri).slice(0, 100) : null)
      .input('Note', sql.NVarChar(500), noteParts.join(' | ') || 'Xuất kho')
      .input('ReferenceNo', sql.NVarChar(60), refNo)
      .input('MaterialID', sql.Int, materialId)
      .input('BuildID', sql.Int, buildId)
      .input('CreatedBy', sql.Int, actorId || 1)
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
    transactionsInserted += 1;
  }

  return { lotRecordId, transactionsInserted };
}

/**
 * Đồng bộ hàng loạt các dòng từ bảng Staging Kho (4 nhóm) sang dbo.InventoryLots + dbo.InventoryTransactions.
 */
async function syncStagingWarehouseRows(pool, sourceKey, rows = [], actorId = 1) {
  const group = detectWarehouseGroup(sourceKey);
  if (!group || !Array.isArray(rows) || rows.length === 0) return { syncedLots: 0 };

  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let syncedLots = 0;

  try {
    for (let i = 0; i < rows.length; i += 1) {
      const normalized = normalizeWarehouseRow(rows[i], {
        group,
        sheetName: sourceKey,
        rowIndex: i + 1,
      });
      const result = await upsertWarehouseLotAndTransactions(transaction, normalized, actorId);
      if (result && result.lotRecordId) syncedLots += 1;
    }
    await transaction.commit();
    return { syncedLots };
  } catch (err) {
    try { await transaction.rollback(); } catch (_) {}
    throw err;
  }
}

/**
 * Chuẩn hóa 1 dòng Excel (array values + colMap) thành { lotPayload, outTransactions }.
 * Dùng cho luồng stream importExcel (MODE WAREHOUSE_DIRECT).
 */
function buildWarehouseRowPayload(values, group, sheetName, colMap, rowIndex) {
  return normalizeWarehouseRow(values, { group, sheetName, colMap, rowIndex });
}

/**
 * Đồng bộ hàng loạt các dòng đã chuẩn hóa ({ lotPayload, outTransactions })
 * từ stream import Excel vào dbo.InventoryLots + dbo.InventoryTransactions.
 * rows là mảng payload đã qua buildWarehouseRowPayload (hoặc normalizeWarehouseRow).
 */
async function syncWarehouseRows(pool, rows = [], actorId = 1) {
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let lotsUpserted = 0;
  let transactionsInserted = 0;

  try {
    for (const row of rows || []) {
      const { lotPayload, outTransactions = [] } = row || {};
      if (!lotPayload || !lotPayload.materialName || !lotPayload.lotCode) continue;

      const result = await upsertWarehouseLotAndTransactions(
        transaction,
        { lotPayload, outTransactions },
        actorId
      );
      if (result && result.lotRecordId) {
        lotsUpserted += 1;
        transactionsInserted += Number(result.transactionsInserted) || 0;
      }
    }
    await transaction.commit();
    return { lotsUpserted, transactionsInserted };
  } catch (err) {
    try { await transaction.rollback(); } catch (_) {}
    throw err;
  }
}

module.exports = {
  WAREHOUSE_HEADER_VARIANTS,
  detectWarehouseGroup,
  detectWarehouseColumnMap,
  normalizeWarehouseRow,
  buildWarehouseRowPayload,
  upsertWarehouseLotAndTransactions,
  syncStagingWarehouseRows,
  syncWarehouseRows,
};
