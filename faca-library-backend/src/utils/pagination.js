// ============================================================================
// utils/pagination.js
// Ham dung chung phan tich tham so phan trang, sap xep & chuan hoa response
// cho cac API danh sach quy mo 10.000+ dong.
// ============================================================================

function parsePagination(query = {}, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const isAll = query.all === 'true' || query.all === '1' || query.all === true;
  const rawPage = parseInt(query.page, 10);
  const rawSize = parseInt(query.pageSize ?? query.limit, 10);

  const page = Math.max(1, Number.isNaN(rawPage) ? 1 : rawPage);
  const pageSize = Math.max(
    1,
    Math.min(maxLimit, Number.isNaN(rawSize) ? defaultLimit : rawSize),
  );
  const offset = (page - 1) * pageSize;

  return {
    page,
    pageSize,
    limit: pageSize,
    offset,
    isAll,
  };
}

function normalizeSortDir(dir, defaultDir = 'ASC') {
  const d = String(dir || '').trim().toLowerCase();
  if (d === 'desc') return 'DESC';
  if (d === 'asc') return 'ASC';
  return defaultDir;
}

/**
 * Chuan hoa cau truc response phan trang thong nhat:
 * { success: true, data, pagination: { page, pageSize, totalItems, totalPages, ... } }
 * Giu them alias cu (currentPage, limit, totalCount, totalRows, hasNextPage) de tuong thich nguoc.
 */
function buildPaginatedResponse(data, { page, pageSize, totalItems, isAll = false }, extra = {}) {
  const safeTotal = Math.max(0, Number(totalItems) || 0);
  const safeSize = isAll ? Math.max(1, safeTotal) : Math.max(1, Number(pageSize) || 50);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(safeTotal / safeSize));
  const safePage = isAll ? 1 : Math.min(Math.max(1, Number(page) || 1), totalPages);

  return {
    success: true,
    data,
    pagination: {
      page: safePage,
      pageSize: safeSize,
      totalItems: safeTotal,
      totalPages,
      // Legacy aliases (tuong thich nguoc Frontend cu)
      currentPage: safePage,
      limit: safeSize,
      totalCount: safeTotal,
      totalRows: safeTotal,
      hasNextPage: safePage < totalPages,
    },
    ...extra,
  };
}

module.exports = {
  parsePagination,
  normalizeSortDir,
  buildPaginatedResponse,
};
