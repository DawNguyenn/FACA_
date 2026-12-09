// ============================================================================
// services/eltSyncService.js
// Dieu phoi Stored Procedures ELT (Staging -> Core) va anh xa truy van Web
// sang 3 Core SQL Views:
//   - dbo.vw_Web_LabAndLeftOver
//   - dbo.vw_Web_InventorySummary
//   - dbo.vw_Web_InventoryOutboundPivot
//   - dbo.vw_Web_TransactionHistory
// ============================================================================
const crypto = require('crypto');
const { sql } = require('../config/db');
const { invalidateMasterDataCache } = require('./masterData.service');

const VIEWS = {
  LAB_LEFTOVER: 'dbo.vw_Web_Issues_Unified',
  ISSUES_UNIFIED: 'dbo.vw_Web_Issues_Unified',
  INVENTORY_MASTER: 'dbo.vw_Web_Inventory_Master',
  INVENTORY_SUMMARY: 'dbo.vw_Web_Inventory_Master',
  INVENTORY_WITH_OUTBOUNDS: 'dbo.vw_Web_Inventory_WithOutbounds',
  INVENTORY_PIVOT: 'dbo.vw_Web_Inventory_WithOutbounds',
  TRANSACTION_HISTORY: 'dbo.vw_Web_TransactionHistory',
};

// In-memory lock cho sp_ETL_RunAll de tranh chay song song 2 luong cung luc
let activeFullEtlPromise = null;

// In-memory lock theo sourceKey de tranh chay song song 2 luong ELT cho cung 1 bang
const activeSyncLocks = new Map();

// Anh xa ten cot hien thi cu (Excel/Grid) -> ten cot chuan tren View Core
const LAB_COL_MAP = {
  STT: 'STT',
  Sample_Type: 'SampleType',
  Model: 'Model',
  Barcode: 'Barcode',
  VCM_ID: 'VcmId',
  Config: 'Config',
  Process_Stage: 'ProcessStage',
  Failure_Type: 'FailureType',
  Error_No: 'ErrorNo',
  Received_Date: 'ReceivedDate',
  Receiver: 'Receiver',
  Analysis_Status: 'AnalysisStatus',
  Failure_Status: 'FailureStatus',
  DRI_FA: 'DriFa',
  Delivery_Date: 'DeliveryDate',
  Time_Hour: 'TimeHour',
  Current_Symptom: 'CurrentSymptom',
  Return_Date: 'ReturnDate',
  Note: 'Note',
};

const INVENTORY_COL_MAP = {
  Change_Date: 'ChangeDate',
  Model: 'Model',
  Build: 'Build',
  Received_Date: 'ReceivedDate',
  Receiving_Date: 'ReceivedDate',
  Material: 'Material',
  Vendor: 'Vendor',
  Description: 'Description',
  Config: 'Config',
  Shipment_Qty: 'ShipmentQty',
  Qty: 'ShipmentQty',
  STT_pack: 'STTPack',
  Lot_ID: 'LotId',
  NO_ID: 'NoID',
  Pack_Qty: 'PackQty',
  IQA_Scrap: 'IQAScrap',
  DRI: 'DRI',
  RnD: 'DRI',
  Qty_Ton_Kho: 'QtyTonKho',
  Ton_Kho: 'QtyTonKho',
  Tong_ton: 'QtyTonKho',
  Qty_Xuat_Hang: 'QtyXuatHang',
  IQA_Result: 'IQAResult',
  Location: 'Location',
  Special_Note: 'SpecialNote',
  Output_Date: 'OutputDate',
  Output_date: 'OutputDate',
  Receiver: 'Receiver',
  Ma_NV: 'MaNhanVien',
  Ghi_Chu: 'GhiChu',
  Tong_Qty_Ton: 'TongQtyTonCaDon',
  Dem_SL: 'DemSoLuongPack',
  So_pack: 'DemSoLuongPack',
  Bill: 'Bill',
  BL: 'Bill',
  IV: 'IV',
  Invoice: 'IV',
  Po_No: 'PONo',
  Part_No: 'PartNo',
  Fabrication_Name: 'FabricationName',
  UOM: 'UOM',
  Xuat_1_Date: 'Xuat_1_Date',
  Xuat_1_DRI: 'Xuat_1_DRI',
  Xuat_1_Qty: 'Xuat_1_Qty',
  Xuat_1_Note: 'Xuat_1_Note',
  Xuat_2_Date: 'Xuat_2_Date',
  Xuat_2_DRI: 'Xuat_2_DRI',
  Xuat_2_Qty: 'Xuat_2_Qty',
  Xuat_3_Date: 'Xuat_3_Date',
  Xuat_3_DRI: 'Xuat_3_DRI',
  Xuat_3_Qty: 'Xuat_3_Qty',
  Xuat_4_Date: 'Xuat_4_Date',
  Xuat_4_DRI: 'Xuat_4_DRI',
  Xuat_4_Qty: 'Xuat_4_Qty',
  Xuat_5_Date: 'Xuat_5_Date',
  Xuat_5_DRI: 'Xuat_5_DRI',
  Xuat_5_Qty: 'Xuat_5_Qty',
  Xuat_6_Date: 'Xuat_6_Date',
  Xuat_6_DRI: 'Xuat_6_DRI',
  Xuat_6_Qty: 'Xuat_6_Qty',
  Xuat_7_Date: 'Xuat_7_Date',
  Xuat_7_DRI: 'Xuat_7_DRI',
  Xuat_7_Qty: 'Xuat_7_Qty',
  Xuat_8_Date: 'Xuat_8_Date',
  Xuat_8_DRI: 'Xuat_8_DRI',
  Xuat_8_Qty: 'Xuat_8_Qty',
};

/**
 * Sinh ma ImportBatchId duy nhat cho moi dot BULK INSERT / Upload.
 */
function generateImportBatchId(prefix = 'BATCH') {
  const ts = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

/**
 * Xac dinh Core SQL View, cot PK, dieu kien loc va ban do cot cho 1 sourceKey.
 */
function resolveCoreViewConfig(sourceKey) {
  const key = String(sourceKey || '').trim().toLowerCase();

  if (key.startsWith('lab_')) {
    return {
      viewName: VIEWS.LAB_LEFTOVER,
      idCol: 'IssueId',
      baseWhere: "DataGroup = N'LAB' AND SourceKey = @SourceKey",
      sourceKeyParam: key,
      colMap: LAB_COL_MAP,
      defaultOrderBy: 'ReceivedDate DESC, IssueId DESC',
    };
  }

  if (key.startsWith('leftover_')) {
    return {
      viewName: VIEWS.LAB_LEFTOVER,
      idCol: 'IssueId',
      baseWhere: "DataGroup = N'LEFTOVER' AND SourceKey = @SourceKey",
      sourceKeyParam: key,
      colMap: LAB_COL_MAP,
      defaultOrderBy: 'ReceivedDate DESC, IssueId DESC',
    };
  }

  return {
    viewName: VIEWS.INVENTORY_WITH_OUTBOUNDS,
    idCol: 'LotRecordId',
    baseWhere: 'SourceKey = @SourceKey',
    sourceKeyParam: key,
    colMap: INVENTORY_COL_MAP,
    defaultOrderBy: 'ChangeDate DESC, LotId ASC, LotRecordId DESC',
  };
}

/**
 * Map ten cot client (vd 'Received_Date' hoac 'ReceivedDate') sang ten cot thuc te tren View.
 */
function mapColumnToView(colName, colMap) {
  if (!colName) return null;
  if (colMap[colName]) return colMap[colName];
  const lower = String(colName).toLowerCase();
  for (const [k, v] of Object.entries(colMap)) {
    if (k.toLowerCase() === lower || v.toLowerCase() === lower) {
      return v;
    }
  }
  return null;
}

/**
 * Goi Stored Procedure dbo.sp_ELT_SyncSource ngay sau khi BULK INSERT vao Staging.
 * Co co che lock theo sourceKey trong RAM de khong chay song song 2 luong cung luc.
 */
async function syncSourceToCore(pool, sourceKey, importBatchId = null) {
  const normalizedKey = String(sourceKey || '').trim().toLowerCase();
  if (!normalizedKey) {
    throw new Error('SourceKey khong hop le khi dong bo ELT.');
  }

  if (activeSyncLocks.has(normalizedKey)) {
    return activeSyncLocks.get(normalizedKey);
  }

  const batchId = importBatchId || generateImportBatchId('ELT');
  const runPromise = (async () => {
    const rs = await pool
      .request()
      .input('SourceKey', sql.NVarChar(50), normalizedKey)
      .input('ImportBatchId', sql.NVarChar(64), batchId)
      .execute('dbo.sp_ELT_SyncSource');

    const row = rs.recordset && rs.recordset[0] ? rs.recordset[0] : null;
    invalidateMasterDataCache(['projects', 'builds', 'vendors', 'materials', 'issue_categories']);
    return {
      sourceKey: row?.SourceKey || normalizedKey,
      sourceTable: row?.SourceTable || null,
      targetGroup: row?.TargetGroup || null,
      importBatchId: row?.ImportBatchId || batchId,
      rowsMerged: Number(row?.RowsMerged || 0),
      transactionsMerged: Number(row?.TransactionsMerged || 0),
    };
  })();

  activeSyncLocks.set(normalizedKey, runPromise);
  try {
    return await runPromise;
  } finally {
    activeSyncLocks.delete(normalizedKey);
  }
}

/**
 * Goi Stored Procedure dbo.sp_ELT_SyncAll de dong bo toan bo cac nguon Staging -> Core.
 */
async function syncAllToCore(pool, importBatchId = null) {
  const batchId = importBatchId || generateImportBatchId('ELT-ALL');
  const rs = await pool
    .request()
    .input('ImportBatchId', sql.NVarChar(64), batchId)
    .execute('dbo.sp_ELT_SyncAll');

  invalidateMasterDataCache();
  return {
    importBatchId: batchId,
    results: rs.recordset || [],
  };
}

/**
 * Dem tong so ban ghi cua 1 sourceKey tu Core SQL View (khong SELECT tu bang Staging).
 */
async function getViewRowCount(pool, sourceKey) {
  try {
    const cfg = resolveCoreViewConfig(sourceKey);
    const rs = await pool
      .request()
      .input('SourceKey', sql.NVarChar(50), cfg.sourceKeyParam)
      .query(`SELECT COUNT(*) AS Total FROM ${cfg.viewName} WHERE ${cfg.baseWhere};`);
    return rs.recordset[0] ? Number(rs.recordset[0].Total) : null;
  } catch {
    return null;
  }
}

/**
 * Goi Stored Procedure dbo.sp_ETL_RunAll (MasterData -> Issues -> Inventory + UPDATE STATISTICS).
 * Co in-memory lock de tranh chay song song nhieu luong khi upload Excel lien tiep.
 */
async function runFullEtl(pool) {
  if (activeFullEtlPromise) {
    return activeFullEtlPromise;
  }

  activeFullEtlPromise = (async () => {
    const rs = await pool.request().execute('dbo.sp_ETL_RunAll');
    invalidateMasterDataCache();
    return {
      summary: rs.recordset || [],
    };
  })();

  try {
    return await activeFullEtlPromise;
  } finally {
    activeFullEtlPromise = null;
  }
}

module.exports = {
  VIEWS,
  LAB_COL_MAP,
  INVENTORY_COL_MAP,
  generateImportBatchId,
  resolveCoreViewConfig,
  mapColumnToView,
  syncSourceToCore,
  syncAllToCore,
  runFullEtl,
  getViewRowCount,
};
