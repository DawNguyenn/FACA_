// ============================================================================
// utils/dbHelpers.js
// Cac ham tien ich dung chung khi thao tac SQL Server (MSSQL):
//   - makeRequest(dbOrTx)
//   - getTableColumns(dbOrTx, tableName) (co cache)
//   - toPositiveIntOrNull(val)
//   - resolveActorId(req, body)
//   - resolveFallbackEmployeeId(tx, actorId)
//   - appendOptionalColumns(req, colsSet, optionalFields, insertCols, insertVals)
// ============================================================================
const { sql } = require('../config/db');

const tableColumnsCache = new Map();

function makeRequest(dbOrTx) {
  return dbOrTx instanceof sql.Transaction
    ? new sql.Request(dbOrTx)
    : dbOrTx.request();
}

async function getTableColumns(dbOrTx, tableName) {
  const key = String(tableName || '').replace(/^dbo\./i, '');
  if (tableColumnsCache.has(key)) {
    return tableColumnsCache.get(key);
  }
  const res = await makeRequest(dbOrTx)
    .input('TableName', sql.VarChar(128), key)
    .query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = @TableName;
    `);
  const cols = new Set((res.recordset || []).map((r) => r.COLUMN_NAME));
  tableColumnsCache.set(key, cols);
  return cols;
}

function toPositiveIntOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function resolveActorId(req, body = {}) {
  return (
    toPositiveIntOrNull(req?.user?.userId) ??
    toPositiveIntOrNull(req?.user?.user_id) ??
    toPositiveIntOrNull(req?.user?.id) ??
    toPositiveIntOrNull(req?.user?.employeeId) ??
    toPositiveIntOrNull(req?.user?.EmployeeID) ??
    toPositiveIntOrNull(body?.EmployeeID ?? body?.employeeId) ??
    null
  );
}

async function resolveFallbackEmployeeId(dbOrTx, actorId) {
  const parsed = toPositiveIntOrNull(actorId);
  if (parsed) return parsed;

  try {
    const userCols = await getTableColumns(dbOrTx, 'users');
    if (userCols.has('user_id')) {
      const activeFilter = userCols.has('is_active') ? 'WHERE is_active = 1' : '';
      const res = await makeRequest(dbOrTx).query(`
        SELECT TOP 1 user_id AS id
        FROM dbo.users
        ${activeFilter}
        ORDER BY user_id ASC;
      `);
      const found = toPositiveIntOrNull(res.recordset?.[0]?.id);
      if (found) return found;
    }
  } catch (_) {}

  return 1;
}

function appendOptionalColumns(req, colsSet, optionalFields, insertCols, insertVals) {
  for (const [colName, sqlType, val] of optionalFields) {
    if (colsSet.has(colName)) {
      req.input(colName, sqlType, val);
      insertCols.push(colName);
      insertVals.push(`@${colName}`);
    }
  }
}

module.exports = {
  makeRequest,
  getTableColumns,
  toPositiveIntOrNull,
  resolveActorId,
  resolveFallbackEmployeeId,
  appendOptionalColumns,
};
