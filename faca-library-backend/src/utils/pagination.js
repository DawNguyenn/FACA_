// ============================================================================
// utils/pagination.js
// Ham dung chung phan tich tham so phan trang & sap xep cho cac API danh sach.
// ============================================================================

function parsePagination(query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const rawPage = parseInt(query.page, 10);
  const rawLimit = parseInt(query.limit, 10);
  const page = Math.max(1, Number.isNaN(rawPage) ? 1 : rawPage);
  const limit = Math.max(1, Math.min(maxLimit, Number.isNaN(rawLimit) ? defaultLimit : rawLimit));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

function normalizeSortDir(dir, defaultDir = 'ASC') {
  const d = String(dir || '').trim().toLowerCase();
  if (d === 'desc') return 'DESC';
  if (d === 'asc') return 'ASC';
  return defaultDir;
}

module.exports = {
  parsePagination,
  normalizeSortDir,
};
