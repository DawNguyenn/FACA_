// services/npiStagingSyncService.js
// Đồng bộ xuất kho NPI từ phiếu NPI_MaterialRequestLines sang các bảng dbo.Staging_*.
// Chạy bên trong cùng SQL Transaction của warehouseConfirmRequest.

const sql = require('mssql');
const { writeAuditLogSafe } = require('./auditLogService');

const TODAY = () => new Date().toISOString().slice(0, 10); // yyyy-MM-dd

const PROJECT_TABLES = [
  'dbo.Staging_SBN27',
  'dbo.Staging_CLO27',
  'dbo.Staging_SC_A_27',
  'dbo.Staging_PDX27',
  'dbo.Staging_PSM27',
  'dbo.Staging_ATW',
  'dbo.Staging_RENO27',
  'dbo.Staging_CHS',
];

const NVL_TABLES = [
  'dbo.Staging_NVL_Tray',
  'dbo.Staging_NVL_Cap',
  'dbo.Staging_NVL_SMT27',
];

const HTCC_TABLES = ['dbo.Staging_NVL_HTCC_SMT'];
const SPARE_TABLES = ['dbo.Staging_SparePart'];
const TONGTON_TABLES = ['dbo.Staging_TongTon'];

const ALL_STAGING_TABLES = [
  ...PROJECT_TABLES,
  ...NVL_TABLES,
  ...HTCC_TABLES,
  ...SPARE_TABLES,
  ...TONGTON_TABLES,
];

const TABLE_KEYWORD_MAP = [
  { keys: ['PSM'], table: 'dbo.Staging_PSM27' },
  { keys: ['SBN'], table: 'dbo.Staging_SBN27' },
  { keys: ['CLO'], table: 'dbo.Staging_CLO27' },
  { keys: ['SC_A', 'SCA'], table: 'dbo.Staging_SC_A_27' },
  { keys: ['PDX'], table: 'dbo.Staging_PDX27' },
  { keys: ['ATW'], table: 'dbo.Staging_ATW' },
  { keys: ['RENO'], table: 'dbo.Staging_RENO27' },
  { keys: ['CHS'], table: 'dbo.Staging_CHS' },
  { keys: ['HTCC'], table: 'dbo.Staging_NVL_HTCC_SMT' },
  { keys: ['TRAY'], table: 'dbo.Staging_NVL_Tray' },
  { keys: ['CAP'], table: 'dbo.Staging_NVL_Cap' },
  { keys: ['SMT'], table: 'dbo.Staging_NVL_SMT27' },
];

const tableColsCache = new Map();

async function getTableColumns(dbOrTx, tableName, useCache = false) {
  const bare = String(tableName || '').replace(/^dbo\./i, '');
  if (useCache && tableColsCache.has(bare)) {
    return tableColsCache.get(bare);
  }
  const rs = await new sql.Request(dbOrTx)
    .input('TableName', sql.NVarChar(128), bare)
    .query(`
      SELECT c.name AS ColumnName
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = @TableName
      ORDER BY c.column_id;
    `);
  const colSet = new Set((rs.recordset || []).map((r) => r.ColumnName));
  if (useCache) {
    tableColsCache.set(bare, colSet);
  }
  return colSet;
}

function inferStagingTableFromLine(line) {
  const modelConfig = String(line.ModelConfigName || '').toUpperCase();
  const config = String(line.Config || '').toUpperCase();
  const materialType = String(line.MaterialType || '').toUpperCase();
  const materialDesc = String(line.MaterialDescription || '').toUpperCase();
  const lgPartNo = String(line.LG_PartNo || '').toUpperCase();
  const haystack = [modelConfig, config, materialType, materialDesc, lgPartNo].join(' ');

  for (const { keys, table } of TABLE_KEYWORD_MAP) {
    if (keys.some((k) => haystack.includes(k))) {
      const src = String(table).replace(/^dbo\.Staging_/i, '').toLowerCase();
      return { table, sourceKey: src };
    }
  }
  return null;
}

async function findMatchingStagingRow(dbOrTx, line, lotIdOverride = null) {
  const materialDesc = line.MaterialDescription ? String(line.MaterialDescription).trim() : null;
  const config = line.Config ? String(line.Config).trim() : null;
  const modelConfig = line.ModelConfigName ? String(line.ModelConfigName).trim() : null;
  const lotId = (lotIdOverride ?? line.LotID) ? String(lotIdOverride ?? line.LotID).trim() : null;
  if (!materialDesc) return null;

  const conditionSets = [
    { desc: true, config: true, lot: true },
    { desc: true, config: false, lot: true },
    { desc: true, config: true, lot: false },
    { desc: true, config: false, lot: false },
  ];

  for (const cond of conditionSets) {
    for (const table of ALL_STAGING_TABLES) {
      const cols = await getTableColumns(dbOrTx, table, false);
      const hasDesc = cols.has('Description') || cols.has('Material');
      const hasConfig = cols.has('Config');
      const hasLot = cols.has('Lot_ID');
      if (!hasDesc) continue;
      if (cond.config && !hasConfig) continue;
      if (cond.lot && !hasLot) continue;

      const req = new sql.Request(dbOrTx);
      req.input('MaterialDesc', sql.NVarChar(255), materialDesc);

      const descClause =
        cols.has('Description') && cols.has('Material')
          ? '([Description] = @MaterialDesc OR [Material] = @MaterialDesc)'
          : cols.has('Description')
            ? '[Description] = @MaterialDesc'
            : '[Material] = @MaterialDesc';

      let where = descClause;

      if (cond.config) {
        const cfgVal = config || modelConfig || null;
        if (!cfgVal) continue;
        req.input('ConfigVal', sql.NVarChar(100), cfgVal);
        where += ' AND ([Config] = @ConfigVal)';
      }

      if (cond.lot) {
        if (!lotId) continue;
        req.input('LotIDVal', sql.VarChar(100), lotId);
        where += ' AND ([Lot_ID] = @LotIDVal)';
      }

      const orderBy = cols.has('StagingID') ? '[StagingID] DESC' : '(SELECT 1)';
      const sqlText = `
        SELECT TOP 1 *
        FROM ${table}
        WHERE ${where}
        ORDER BY ${orderBy};
      `;
      const result = await req.query(sqlText);
      if (result.recordset && result.recordset.length > 0) {
        return { table, cols, matchedRow: result.recordset[0] };
      }
    }
  }
  return null;
}

async function resolveStagingTarget(dbOrTx, line, lotIdOverride = null) {
  const matched = await findMatchingStagingRow(dbOrTx, line, lotIdOverride);
  if (matched) {
    return {
      table: matched.table,
      sourceKey: String(matched.table).replace(/^dbo\.Staging_/i, '').toLowerCase(),
      cols: matched.cols,
      matchedRow: matched.matchedRow,
      inferred: false,
    };
  }

  const inferred = inferStagingTableFromLine(line);
  if (!inferred) return null;

  const cols = await getTableColumns(dbOrTx, inferred.table, false);
  return {
    table: inferred.table,
    sourceKey: inferred.sourceKey,
    cols,
    matchedRow: null,
    inferred: true,
  };
}

function buildStagingUpdateSetParts(cols, today, receiver, dri) {
  const parts = [];
  const totalCols = ['Tong_Qty_Ton', 'Qty_Ton_Kho', 'Ton_Kho'];
  const shipmentCol = 'Shipment_Qty';

  for (const col of totalCols) {
    if (!cols.has(col)) continue;
    const hasShip = cols.has(shipmentCol);
    const baseExpr = hasShip
      ? `COALESCE(NULLIF(LTRIM(RTRIM(CAST([${col}] AS NVARCHAR(100)))), ''), NULLIF(LTRIM(RTRIM(CAST([${shipmentCol}] AS NVARCHAR(100)))), ''))`
      : `NULLIF(LTRIM(RTRIM(CAST([${col}] AS NVARCHAR(100)))), '')`;

    parts.push(
      `[${col}] = CASE ` +
        `WHEN ${baseExpr} IS NOT NULL AND TRY_CAST(${baseExpr} AS FLOAT) IS NOT NULL THEN ` +
          `CASE WHEN TRY_CAST(${baseExpr} AS FLOAT) - @Qty < 0 THEN 0 ` +
          `ELSE TRY_CAST(${baseExpr} AS FLOAT) - @Qty END ` +
        `ELSE [${col}] END`
    );
  }

  if (cols.has('Output_Date')) parts.push('[Output_Date] = @Today');
  if (cols.has('Output_date')) parts.push('[Output_date] = @Today');
  if (cols.has('Change_Date')) parts.push('[Change_Date] = @Today');
  if (receiver && cols.has('Receiver')) parts.push('[Receiver] = @Receiver');
  if (receiver && cols.has('Ma_NV')) parts.push('[Ma_NV] = @Receiver');
  if (dri && cols.has('DRI')) parts.push('[DRI] = @DRI');
  if (dri && cols.has('RnD')) parts.push('[RnD] = @DRI');

  if (cols.has('Ghi_Chu')) {
    parts.push(
      `[Ghi_Chu] = CASE WHEN COALESCE(CAST([Ghi_Chu] AS NVARCHAR(MAX)), '') = '' ` +
        `THEN N'Xuất NPI: ' + @DocNo ` +
        `ELSE CAST([Ghi_Chu] AS NVARCHAR(MAX)) + N'; Xuất NPI: ' + @DocNo END`
    );
  }

  if (cols.has('Qty_Xuat_Hang')) {
    parts.push('[Qty_Xuat_Hang] = COALESCE([Qty_Xuat_Hang], 0) + @Qty');
  }

  if (cols.has('Xuat_1_Date') && cols.has('Xuat_1_DRI') && cols.has('Xuat_1_Qty')) {
    for (let k = 1; k <= 8; k += 1) {
      const dateCol = `Xuat_${k}_Date`;
      const driCol = `Xuat_${k}_DRI`;
      const qtyCol = `Xuat_${k}_Qty`;
      const noteCol = `Xuat_${k}_Note`;
      if (cols.has(dateCol) && cols.has(driCol) && cols.has(qtyCol)) {
        const emptyCond = `(COALESCE(CAST([${dateCol}] AS NVARCHAR(50)), '') = '' OR [${dateCol}] IS NULL)`;
        parts.push(
          `[${dateCol}] = CASE WHEN ${emptyCond} THEN @Today ELSE [${dateCol}] END`,
          `[${driCol}] = CASE WHEN ${emptyCond} THEN @DRI ELSE [${driCol}] END`,
          `[${qtyCol}] = CASE WHEN ${emptyCond} THEN @Qty ELSE [${qtyCol}] END`
        );
        if (cols.has(noteCol)) {
          parts.push(
            `[${noteCol}] = CASE WHEN ${emptyCond} THEN N'Xuất NPI: ' + @DocNo ELSE [${noteCol}] END`
          );
        }
        break;
      }
    }
  }

  return parts;
}

function buildStagingInsert(tx, cols, table, today, receiver, dri, docNo, qtyToIssue, line, lotId) {
  const colList = [];
  const paramList = [];
  const req = new sql.Request(tx);

  const addCol = (colName, val, type) => {
    if (!cols.has(colName)) return;
    colList.push(`[${colName}]`);
    const pname = `P_${colName.replace(/[^A-Za-z0-9_]/g, '_')}`;
    paramList.push(`@${pname}`);
    req.input(pname, type, val);
  };

  addCol('Change_Date', today, sql.Date);
  addCol('Output_Date', today, sql.Date);
  addCol('Output_date', today, sql.Date);
  addCol('Model', line.ModelConfigName || line.Config || null, sql.NVarChar(100));
  addCol('Config', line.Config || line.ModelConfigName || null, sql.NVarChar(100));
  addCol('Description', line.MaterialDescription || null, sql.NVarChar(255));
  addCol('Material', line.MaterialDescription || null, sql.NVarChar(100));
  addCol('Lot_ID', lotId || null, sql.VarChar(100));
  addCol('Shipment_Qty', qtyToIssue, sql.Decimal(18, 4));
  addCol('Qty_Ton_Kho', 0, sql.Decimal(18, 4));
  addCol('Tong_Qty_Ton', 0, sql.Decimal(18, 4));
  addCol('Ton_Kho', 0, sql.Decimal(18, 4));
  addCol('Receiver', receiver || null, sql.NVarChar(150));
  addCol('Ma_NV', receiver || null, sql.NVarChar(50));
  addCol('DRI', dri || null, sql.NVarChar(150));
  addCol('Ghi_Chu', `Xuất NPI: ${docNo || ''}`, sql.NVarChar(255));
  addCol('RnD', dri || null, sql.NVarChar(100));
  addCol('Part_No', line.LG_PartNo || null, sql.NVarChar(50));
  addCol('UOM', line.Unit || null, sql.NVarChar(50));
  addCol('Qty', qtyToIssue, sql.Decimal(18, 4));
  addCol('Receiving_Date', today, sql.Date);
  addCol('Xuat_1_Qty', qtyToIssue, sql.Decimal(18, 4));
  addCol('Xuat_1_DRI', dri || null, sql.NVarChar(100));
  addCol('Xuat_1_Note', `Xuất NPI: ${docNo || ''}`, sql.NVarChar(255));
  addCol('Xuat_1_Date', today, sql.Date);

  if (colList.length === 0) return null;

  return {
    req,
    sql: `INSERT INTO ${table} (${colList.join(', ')}) VALUES (${paramList.join(', ')}); SELECT CAST(SCOPE_IDENTITY() AS BIGINT) AS NewStagingID;`,
  };
}

async function syncStagingLine(pool, tx, sourceKey, table, line, qtyToIssue, lotId, warehouseSig, actorId, docNo, matchedRow = null) {
  const cols = await getTableColumns(tx, table, false);
  const today = TODAY();
  const receiver = warehouseSig || '';
  const dri = warehouseSig || '';

  const setParts = buildStagingUpdateSetParts(cols, today, receiver, dri);

  if (setParts.length === 0) {
    const insert = buildStagingInsert(tx, cols, table, today, receiver, dri, docNo, qtyToIssue, line, lotId);
    if (!insert) return { updated: 0, reason: 'No matching columns and cannot insert' };
    try {
      const res = await insert.req.query(insert.sql);
      const newId = res.recordset?.[0]?.NewStagingID || null;
      await writeAuditLogSafe(pool, {
        tableName: String(table).replace(/^dbo\./i, ''),
        recordId: String(newId || lotId || line.LG_PartNo || line.MaterialDescription || 'NPI'),
        actionType: 'INSERT',
        changedBy: actorId,
        changedByName: warehouseSig,
        changes: {
          action: 'NPI_OUTBOUND_INSERT',
          sourceKey,
          table,
          qtyToIssue,
          lotId,
          date: today,
          docNo,
        },
        ipAddress: null,
      });
      return { updated: 1, reason: 'inserted_new', newStagingId: newId };
    } catch (err) {
      return { updated: 0, reason: `insert_failed: ${err.message}` };
    }
  }

  const req = new sql.Request(tx);
  req.input('Qty', sql.Decimal(18, 4), qtyToIssue);
  req.input('Today', sql.Date, today);
  req.input('Receiver', sql.NVarChar(150), receiver);
  req.input('DRI', sql.NVarChar(150), dri);
  req.input('DocNo', sql.NVarChar(60), String(docNo || '').slice(0, 60));

  let whereSql = '';
  if (matchedRow && cols.has('StagingID') && matchedRow.StagingID != null) {
    req.input('TargetStagingID', sql.BigInt, Number(matchedRow.StagingID));
    whereSql = '[StagingID] = @TargetStagingID';
  } else {
    const whereParts = [];
    if (cols.has('Lot_ID') && lotId) {
      req.input('WhereLotID', sql.VarChar(100), lotId);
      whereParts.push('[Lot_ID] = @WhereLotID');
    }
    if ((cols.has('Material') || cols.has('Description')) && line.MaterialDescription) {
      req.input('WhereDesc', sql.NVarChar(255), line.MaterialDescription);
      whereParts.push('([Description] = @WhereDesc OR [Material] = @WhereDesc)');
    }
    if (line.Config && cols.has('Config')) {
      req.input('WhereConfig', sql.NVarChar(100), line.Config);
      whereParts.push('[Config] = @WhereConfig');
    }
    if (whereParts.length === 0) {
      return { updated: 0, reason: 'No matchable columns' };
    }
    whereSql = whereParts.join(' AND ');
  }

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
      recordId: String(matchedRow?.StagingID || lotId || line.LG_PartNo || line.MaterialDescription || 'NPI'),
      actionType: 'UPDATE',
      changedBy: actorId,
      changedByName: warehouseSig,
      changes: {
        action: 'NPI_OUTBOUND_SYNC',
        sourceKey,
        table,
        qtyToIssue,
        lotId,
        date: today,
        docNo,
      },
      ipAddress: null,
    });
  }

  return { updated: affected > 0 ? 1 : 0, reason: affected > 0 ? 'ok' : 'no_row_matched' };
}

async function syncNpiOutboundToStaging(pool, tx, line, qtyToIssue, lotId, warehouseSig, actorId, docNo) {
  const dbExecutor = tx || pool;
  const target = await resolveStagingTarget(dbExecutor, line, lotId);
  if (!target) {
    return { synced: false, reason: 'No staging row matched and cannot infer target table' };
  }

  const result = await syncStagingLine(
    pool,
    dbExecutor,
    target.sourceKey,
    target.table,
    line,
    qtyToIssue,
    lotId,
    warehouseSig,
    actorId,
    docNo,
    target.matchedRow
  );

  return {
    synced: result.updated > 0,
    table: target.table,
    reason: result.reason,
    newStagingId: result.newStagingId,
    inferred: target.inferred,
  };
}

module.exports = {
  syncNpiOutboundToStaging,
  resolveStagingTarget,
  getTableColumns,
  findMatchingStagingRow,
  inferStagingTableFromLine,
  PROJECT_TABLES,
  NVL_TABLES,
  HTCC_TABLES,
  SPARE_TABLES,
  TONGTON_TABLES,
  ALL_STAGING_TABLES,
};