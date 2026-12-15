const { parsePagination, buildPaginatedResponse } = require('../utils/pagination');

function pendingScope({ admin, pm, warehouse }) {
  const conditions = [];
  if (admin || pm) {
    conditions.push(admin ? "r.Status = 'PENDING_PM'" :
      "(r.Status = 'PENDING_PM' AND (r.AssignedPmUserID = @DashboardUser OR r.AssignedPmUserID IS NULL))");
  }
  if (admin || warehouse) conditions.push("r.Status = 'PENDING_WAREHOUSE'");
  // Ordinary requesters see only their own open requests.
  if (!conditions.length) return "r.RequesterUserID = @DashboardUser AND r.Status IN ('PENDING_PM','PENDING_WAREHOUSE')";
  return '(' + conditions.join(' OR ') + ')';
}

async function listPage(request, sql, query, clauses, normalize) {
  const keyword = String(query.keyword || '').trim().slice(0, 150);
  if (keyword) {
    request.input('Search', sql.NVarChar(302), '%' + keyword.replace(/[\\%_[]/g, '\\$&') + '%');
    clauses.push('(' + ['DocNo', 'RequesterName', 'Status', 'Remark']
      .map(field => "r." + field + " LIKE @Search ESCAPE '\\'").join(' OR ') + ')');
  }
  const paged = query.page != null || query.pageSize != null || query.limit != null;
  const paging = parsePagination({ ...query, all: false });
  if (paged) {
    request.input('Offset', sql.Int, paging.offset);
    request.input('PageSize', sql.Int, paging.pageSize);
  }
  const where = clauses.join(' AND ');
  const result = await request.query(`
    SELECT r.*, reqUser.full_name AS UserFullName, pmUser.full_name AS PmUserFullName,
      whUser.full_name AS WhUserFullName,
      CASE WHEN r.Status IN ('PENDING_PM','PENDING_WAREHOUSE')
        AND r.CreatedAt < DATEADD(hour,-48,GETDATE()) THEN 1 ELSE 0 END AS IsOverdue
    FROM dbo.NPI_MaterialRequests r
    LEFT JOIN dbo.users reqUser ON r.RequesterUserID = reqUser.user_id
    LEFT JOIN dbo.users pmUser ON r.PmConfirmedByUserID = pmUser.user_id
    LEFT JOIN dbo.users whUser ON r.WarehouseStaffUserID = whUser.user_id
    WHERE ${where}
    ORDER BY r.CreatedAt DESC, r.RequestID DESC
    ${paged ? 'OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY' : ''};
    ${paged ? `SELECT COUNT(*) AS totalItems,
      COUNT(CASE WHEN r.Status IN ('PENDING_PM','PENDING_WAREHOUSE')
        AND r.CreatedAt < DATEADD(hour,-48,GETDATE()) THEN 1 END) AS overdueSla
      FROM dbo.NPI_MaterialRequests r WHERE ${where};` : ''}
  `);
  const data = result.recordset.map(normalize);
  if (!paged) return { success: true, data };
  const { totalItems, overdueSla } = result.recordsets[1][0];
  return buildPaginatedResponse(data, { ...paging, totalItems }, { overdueSla });
}

module.exports = { pendingScope, listPage };
