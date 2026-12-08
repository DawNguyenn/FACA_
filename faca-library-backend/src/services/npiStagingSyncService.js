// services/npiStagingSyncService.js
// Đồng bộ xuất kho NPI từ phiếu NPI_MaterialRequestLines sang các bảng dbo.Staging_*.
// Chạy bên trong cùng SQL Transaction của warehouseConfirmRequest.
const { sql } = require('../config/db');
const { writeAuditLogSafe } = require('./auditLogService');

const TODAY = () => new Date().toISOString().slice(0, 10); // yyyy-MM-dd

const PROJECT_TABLES = [
  'dbo.Staging_SBN27', 'dbo.Staging_CLO27', 'dbo.Staging_SC_A_27',
  'dbo.Staging_PDX27', 'dbo.Staging_PSM27', 'dbo.Staging_ATW',
  'dbo.Staging_RENO27', 'dbo.Staging_CHS',
];

const NVL_TABLES = [
  'dbo.Staging_NVL_Tray', 'dbo.Staging_NVL_Cap', 'dbo.Staging_NVL_SMT27',
];

const HTCC_TABLES = ['dbo.Staging_NVL_HTCC_SMT'];
const SPARE_TABLES = ['dbo.Staging_SparePart'];
const TONGTON_TABLES = ['dbo.Staging_TongTon'];

const ALL_STAGING_TABLES = [...PROJECT_TABLES, ...NVL_TABLES, ...HTCC_TABLES, ...SPARE_TABLES, ...TONGTON_TABLES];

async function getTableColumns(pool, tableName) {
  const bare = String(tableName || '').replace(/^dbo\./i, '');
  const rs = await pool.request()
    .input('TableName', sql.NVarChar(128), bare)
    .query(`
      SELECT c.name AS ColumnName
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = @TableName
      ORDER BY c.column_id;
    `);
  return new Set((rs.recordset || []).map((r) => r.ColumnName));
}

async function resolveStagingTarget(pool, line) {
  const modelConfig = String(line.ModelConfigName || '').toUpperCase();
  const config = String(line.Config || '').toUpperCase();
  const materialType = String(line.MaterialType || '').toUpperCase();
  const lgPartNo = String(line.LG_PartNo || '').toUpperCase();
  const materialDesc = String(line.MaterialDescription || '').toUpperCase();

  const sourceKeyMap = {
    PSM: 'psm27', PDX: 'pdx27', ATW: 'atw', BOS: 'bos27',
    CHS: 'chs', CLO: 'clo27', RENO: 'reno27', SBN: 'sbn27', SC_A: 'sca27',
  };
  for (const [key, src] of Object.entries(sourceKeyMap)) {
    if (modelConfig.includes(key) || config.includes(key) || lgPartNo.includes(key) || materialDesc.includes(key)) {
      return { sourceKey: src, table: `dbo.Staging_${src.toUpperCase()}` };
    }
  }

  if (materialType === 'HTCC' || modelConfig.includes('HTCC') || config.includes('HTCC')) {
    return { sourceKey: 'htcc', table: 'dbo.Staging_NVL_HTCC_SMT' };
  }

  return null;
}

async function syncStagingLine(pool, tx, sourceKey, table, line, qtyToIssue, lotId, warehouseSig, actorId) {
  const cols = await getTableColumns(pool, table);
  const today = TODAY();
  const receiver = warehouseSig || '';
  const dri = warehouseSig || '';

  const setParts = [];
  const req = new sql.Request(tx);
  req.input('LotID', sql.VarChar(100), lotId || null);
  req.input('MaterialDesc', sql.NVarChar(255), line.MaterialDescription || null);
  req.input('LGPartNo', sql.VarChar(100), line.LG_PartNo || null);
  req.input('Qty', sql.Decimal(18, 4), qtyToIssue);
  req.input('Today', sql.Date, today);
  req.input('Receiver', sql.NVarChar(150), receiver);
  req.input('DRI', sql.NVarChar(150), dri);

  if (PROJECT_TABLES.includes(table) || table === 'dbo.Staging_NVL_HTCC_SMT') {
    if (cols.has('Qty_Ton_Kho')) {
      setParts.push('[Qty_Ton_Kho] = CASE WHEN COALESCE([Qty_Ton_Kho],0) - @Qty < 0 THEN 0 ELSE COALESCE([Qty_Ton_Kho],0) - @Qty END');
    }
    if (cols.has('Tong_Qty_Ton')) {
      setParts.push('[Tong_Qty_Ton] = CASE WHEN COALESCE([Tong_Qty_Ton],0) - @Qty < 0 THEN 0 ELSE COALESCE([Tong_Qty_Ton],0) - @Qty END');
    }
    if (cols.has('Output_Date')) setParts.push('[Output_Date] = @Today');
    if (cols.has('Receiver')) setParts.push('[Receiver] = @Receiver');
    if (cols.has('Ma_NV')) setParts.push('[Ma_NV] = @Receiver');
  } else if (NVL_TABLES.includes(table)) {
    if (cols.has('Ton_Kho')) {
      setParts.push('[Ton_Kho] = CASE WHEN COALESCE([Ton_Kho],0) - @Qty < 0 THEN 0 ELSE COALESCE([Ton_Kho],0) - @Qty END');
    }
    if (cols.has('Tong_Qty_Ton')) {
      setParts.push('[Tong_Qty_Ton] = CASE WHEN COALESCE([Tong_Qty_Ton],0) - @Qty < 0 THEN 0 ELSE COALESCE([Tong_Qty_Ton],0) - @Qty END');
    }
    if (cols.has('Qty_Xuat_Hang')) {
      setParts.push('[Qty_Xuat_Hang] = COALESCE([Qty_Xuat_Hang],0) + @Qty');
    }
    if (cols.has('Output_date')) setParts.push('[Output_date] = @Today');
    if (cols.has('DRI')) setParts.push('[DRI] = @DRI');

    for (let k = 1; k <= 8; k += 1) {
      const dateCol = `Xuat_${k}_Date`;
      const driCol = `Xuat_${k}_DRI`;
      const qtyCol = `Xuat_${k}_Qty`;
      const noteCol = `Xuat_${k}_Note`;
      if (cols.has(dateCol) && cols.has(driCol) && cols.has(qtyCol)) {
        setParts.push(
          `[${dateCol}] = CASE WHEN (COALESCE([${dateCol}],'') = '' OR [${dateCol}] IS NULL) THEN @Today ELSE [${dateCol}] END`,
          `[${driCol}] = CASE WHEN (COALESCE([${dateCol}],'') = '' OR [${dateCol}] IS NULL) THEN @DRI ELSE [${driCol}] END`,
          `[${qtyCol}] = CASE WHEN (COALESCE([${dateCol}],'') = '' OR [${dateCol}] IS NULL) THEN @Qty ELSE [${qtyCol}] END`
        );
        if (cols.has(noteCol)) {
          setParts.push(`[${noteCol}] = CASE WHEN (COALESCE([${dateCol}],'') = '' OR [${dateCol}] IS NULL) THEN N'Xuất NPI' ELSE [${noteCol}] END`);
        }
        break;
      }
    }
  } else if (SPARE_TABLES.includes(table)) {
    if (cols.has('Ton_Kho')) {
      setParts.push('[Ton_Kho] = CASE WHEN COALESCE([Ton_Kho],0) - @Qty < 0 THEN 0 ELSE COALESCE([Ton_Kho],0) - @Qty END');
    }
    if (cols.has('Output_date')) setParts.push('[Output_date] = @Today');
    if (cols.has('DRI')) setParts.push('[DRI] = @DRI');
    if (cols.has('Xuat_1_Qty')) {
      setParts.push(`[Xuat_1_Qty] = CASE WHEN (COALESCE([Output_date],'') = '' OR [Output_date] IS NULL) THEN @Qty ELSE [Xuat_1_Qty] END`);
      setParts.push(`[Xuat_1_DRI] = CASE WHEN (COALESCE([Output_date],'') = '' OR [Output_date] IS NULL) THEN @DRI ELSE [Xuat_1_DRI] END`);
      if (cols.has('Xuat_1_Note')) {
        setParts.push("[Xuat_1_Note] = CASE WHEN (COALESCE([Output_date],'') = '' OR [Output_date] IS NULL) THEN N'Xuất NPI' ELSE [Xuat_1_Note] END");
      }
    }
  } else if (TONGTON_TABLES.includes(table)) {
    if (cols.has('Tong_ton')) {
      setParts.push('[Tong_ton] = CASE WHEN COALESCE([Tong_ton],0) - @Qty < 0 THEN 0 ELSE COALESCE([Tong_ton],0) - @Qty END');
    }
  }

  if (setParts.length === 0) return { updated: 0, reason: 'No matching columns' };

  const whereParts = [];
  if (cols.has('Lot_ID') && lotId) whereParts.push('[Lot_ID] = @LotID');
  if (cols.has('Material') && line.MaterialDescription) whereParts.push('[Material] LIKE @MaterialDesc');
  if (cols.has('Description') && line.MaterialDescription) whereParts.push('[Description] LIKE @MaterialDesc');
  if (cols.has('Part_No') && line.LG_PartNo) whereParts.push('[Part_No] = @LGPartNo');
  if (cols.has('LGPartNo') && line.LG_PartNo) whereParts.push('[LGPartNo] = @LGPartNo');

  if (whereParts.length === 0) return { updated: 0, reason: 'No matchable columns' };

  const whereSql = whereParts.join(' OR ');
  const sqlText = `
    UPDATE TOP (1) ${table}
    SET ${setParts.join(', ')}
    WHERE ${whereSql};
    SELECT @@ROWCOUNT AS Affected;
  `;

  const result = await req.query(sqlText);
  const affected = result.recordset?.[0]?.Affected || 0;

  if (affected > 0) {
    await writeAuditLogSafe(pool, {
      tableName: String(table).replace(/^dbo\./i, ''),
      recordId: String(lotId || line.LG_PartNo || line.MaterialDescription || 'NPI'),
      actionType: 'UPDATE',
      changedBy: actorId,
      changedByName: warehouseSig,
      changes: {
        action: 'NPI_OUTBOUND_SYNC',
        table,
        qtyToIssue,
        lotId,
        date: today,
      },
      ipAddress: null,
    });
  }

  return { updated: affected > 0 ? 1 : 0, reason: affected > 0 ? 'ok' : 'no_row_matched' };
}

async function syncNpiOutboundToStaging(pool, tx, line, qtyToIssue, lotId, warehouseSig, actorId, docNo) {
  const target = await resolveStagingTarget(pool, line);
  if (!target) return { synced: false, reason: 'No staging target resolved' };

  const result = await syncStagingLine(
    pool, tx, target.sourceKey, target.table,
    line, qtyToIssue, lotId, warehouseSig, actorId
  );

  if (result.updated > 0) {
    await writeAuditLogSafe(pool, {
      tableName: String(target.table).replace(/^dbo\./i, ''),
      recordId: String(lotId || line.LG_PartNo || line.MaterialDescription || 'NPI'),
      actionType: 'UPDATE',
      changedBy: actorId,
      changedByName: warehouseSig,
      changes: {
        action: 'NPI_OUTBOUND_SYNC',
        docNo,
        table: target.table,
        sourceKey: target.sourceKey,
        qtyToIssue,
        lotId,
        materialDescription: line.MaterialDescription,
        lgPartNo: line.LG_PartNo,
        config: line.Config,
        modelConfigName: line.ModelConfigName,
        date: TODAY(),
      },
      ipAddress: null,
    });
  }

  return { synced: result.updated > 0, table: target.table, reason: result.reason };
}

module.exports = {
  syncNpiOutboundToStaging,
  resolveStagingTarget,
  getTableColumns,
  PROJECT_TABLES,
  NVL_TABLES,
  HTCC_TABLES,
  SPARE_TABLES,
  TONGTON_TABLES,
};


