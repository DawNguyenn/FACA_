// ============================================================================
// utils/dataFormatters.js
// Ham chuan hoa du lieu (header, date, decimal, string) dung chung cho
// importService, labSyncService, warehouseSyncService, bulkSaveService,
// stagingDataController, issueController va warehouseDataController.
// ============================================================================

const INVALID_DATE_TOKENS = new Set(['-', '--', 'n/a', 'na', 'null', 'undefined', 'tbd', 'none', 'invalid date']);

function normalizeHeaderKey(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/** Kiem tra (year, month, day) co phai ngay hop le theo lich duong hay khong. */
function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatYmd(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parse moi dinh dang ngay dau vao (Excel serial, Date, YYYY-MM-DD, ISO UTC,
 * DD/MM/YYYY, MM/DD/YYYY) sang chuoi chuan SQL DATE 'YYYY-MM-DD' hoac null.
 * Khong lech ngay theo mui gio (+07:00 vs UTC) va tu choi gia tri rac/Invalid Date.
 */
function toSqlDateOrNull(val) {
  if (val === null || val === undefined || val === '') return null;

  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    // Dung UTC de tranh lech -1 ngay voi Date tra ve tu SQL DATE / ExcelJS (00:00:00.000Z)
    return formatYmd(val.getUTCFullYear(), val.getUTCMonth() + 1, val.getUTCDate());
  }

  if (typeof val === 'number') {
    if (Number.isFinite(val) && val > 20000 && val < 80000) {
      const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(val) * 86400000);
      if (!Number.isNaN(date.getTime())) {
        return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
      }
    }
    return null;
  }

  const str = String(val).replace(/"/g, '').trim();
  if (!str || INVALID_DATE_TOKENS.has(str.toLowerCase())) return null;

  // Chuoi so serial Excel (vd "46288")
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    const serial = Number(str);
    if (serial > 20000 && serial < 80000) {
      const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
      if (!Number.isNaN(date.getTime())) {
        return formatYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
      }
    }
    return null;
  }

  // YYYY-MM-DD hoac YYYY/MM/DD (gom ca ISO '2026-09-27T00:00:00.000Z')
  const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    return isValidCalendarDate(y, m, d) ? formatYmd(y, m, d) : null;
  }

  // DD/MM/YYYY hoac MM/DD/YYYY (uu tien chuan VN DD/MM/YYYY; tu dong nhan dien MM/DD/YYYY khi so thu 2 > 12)
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+.*)?$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (p2 > 12 && p1 <= 12) {
      return isValidCalendarDate(y, p1, p2) ? formatYmd(y, p1, p2) : null;
    }
    return isValidCalendarDate(y, p2, p1) ? formatYmd(y, p2, p1) : null;
  }

  return null;
}

/** Nhan dien cot chi luu NGAY (khong gom gio phut giay). */
const isDateOnlyColumn = (colName) => /(?:^|[_ ])date$|Date$/i.test(String(colName || ''));

/**
 * Chuan hoa 1 gia tri ngay khi tra ve JSON API:
 * Tra ve chuoi 'YYYY-MM-DD' gon sach (KHONG bao gio tra '2026-09-27T00:00:00.000Z').
 */
function formatDateOnlyForApi(val) {
  if (val === null || val === undefined || val === '') return null;
  return toSqlDateOrNull(val);
}

/**
 * Chuan hoa toan bo cac cot ngay trong 1 row (Kho / Lab / LeftOver) truoc khi res.json(),
 * loai bo hoan toan dinh dang ISO UTC tho '...T00:00:00.000Z' tu mssql DATE.
 */
function normalizeRowDatesForApi(row) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const [key, val] of Object.entries(out)) {
    if (val === null || val === undefined) continue;
    if (isDateOnlyColumn(key)) {
      const normalized = formatDateOnlyForApi(val);
      if (normalized !== null) {
        out[key] = normalized;
      } else if (val instanceof Date || INVALID_DATE_TOKENS.has(String(val).trim().toLowerCase())) {
        out[key] = null;
      }
    } else if (
      val instanceof Date &&
      !Number.isNaN(val.getTime()) &&
      val.getUTCHours() === 0 &&
      val.getUTCMinutes() === 0 &&
      val.getUTCSeconds() === 0 &&
      val.getUTCMilliseconds() === 0
    ) {
      out[key] = formatYmd(val.getUTCFullYear(), val.getUTCMonth() + 1, val.getUTCDate());
    } else if (typeof val === 'string' && (/^[\s,"]|[\s,"]$|,,|,\s*,/.test(val))) {
      out[key] = cleanStrOrNull(val);
    }
  }
  return out;
}

function toDecimalOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).trim().replace(/[^\d.\-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Lam sach chuoi nhap/hien thi:
 *  - Bo khoang trang thua, chuan hoa "" -> "
 *  - Bo dau " va dau , du thua o dau/cuoi chuoi
 *  - Gom dau , , lien tiep khi noi truong rong
 *  - Cat tien to ngay ISO bi lech cot CSV dinh truoc dau phay (vd '2026-08-22,Dong bo...')
 */
function cleanStrOrNull(val, maxLength = null) {
  if (val === null || val === undefined) return null;
  let s = String(val).replace(/\r\n|\r|\n/g, ' ').trim();
  if (!s) return null;

  // Chuan hoa dau nhay kep bi nhan doi
  s = s.replace(/""/g, '"');
  // Loai bo dau " va dau , du thua o dau/cuoi chuoi
  s = s.replace(/^[\s,"]+|[\s,"]+$/g, '').trim();
  // Gom nhieu dau phay rong lien tiep
  s = s.replace(/,\s*,+/g, ', ').trim();

  if (!s) return null;
  if (maxLength && s.length > maxLength) s = s.slice(0, maxLength);
  return s;
}

/** Noi mang thanh phan an toan (chi noi cac gia tri co thuc, khong sinh ',...' hay 'a, , b'). */
function joinCleanParts(parts = [], separator = ', ') {
  return (Array.isArray(parts) ? parts : [])
    .map((p) => cleanStrOrNull(p))
    .filter(Boolean)
    .join(separator);
}

module.exports = {
  normalizeHeaderKey,
  toSqlDateOrNull,
  isDateOnlyColumn,
  formatDateOnlyForApi,
  normalizeRowDatesForApi,
  toDecimalOrNull,
  cleanStrOrNull,
  joinCleanParts,
};
