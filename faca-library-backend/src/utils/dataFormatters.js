// ============================================================================
// utils/dataFormatters.js
// Ham chuan hoa du lieu (header, date, decimal, string) dung chung cho
// importService, labSyncService, warehouseSyncService.
// ============================================================================

function normalizeHeaderKey(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function toSqlDateOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 80000) {
    const date = new Date(Date.UTC(1899, 11, 30) + val * 86400000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }
  const str = String(val).trim();
  if (!str) return null;
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    const y = dmy[3];
    return `${y}-${m}-${d}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function toDecimalOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).trim().replace(/[^\d.\-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function cleanStrOrNull(val, maxLength = null) {
  if (val === null || val === undefined) return null;
  let s = String(val).trim();
  if (s === '') return null;
  if (maxLength && s.length > maxLength) s = s.slice(0, maxLength);
  return s;
}

module.exports = {
  normalizeHeaderKey,
  toSqlDateOrNull,
  toDecimalOrNull,
  cleanStrOrNull,
};
