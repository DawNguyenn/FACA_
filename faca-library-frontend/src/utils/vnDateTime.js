export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

const vnDateTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const vnDateFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function parseVnDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d{2}:\d{2}:\d{2}\s+\d{2}\/\d{2}\/\d{4}$/.test(raw) || /^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    return null;
  }

  // Chỉ có ngày YYYY-MM-DD -> tạo Date tại 00:00:00 giờ VN (+07:00)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Chuỗi datetime không có timezone -> mặc định là giờ VN (+07:00)
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)) {
    const d = new Date(`${raw.replace(' ', 'T')}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Chuỗi có Z hoặc offset: nếu DB đã lưu giờ VN nhưng driver gắn Z, bỏ Z và gắn +07:00
  const isoNoZoneMatch = raw.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?:Z|\+00:00)?$/i
  );
  if (isoNoZoneMatch) {
    const d = new Date(`${isoNoZoneMatch[1]}T${isoNoZoneMatch[2]}+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatVnDateTime(value, fallback = '—') {
  if (!value) return fallback;
  const d = parseVnDate(value);
  if (!d) return typeof value === 'string' ? value.trim() || fallback : fallback;

  const parts = vnDateTimeFmt.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export function formatVnDate(value, fallback = '—') {
  if (!value) return fallback;
  const d = parseVnDate(value);
  if (!d) return typeof value === 'string' ? value.trim() || fallback : fallback;

  const parts = vnDateFmt.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')}`;
}

/**
 * SQL Server SYSUTCDATETIME() trả về chuỗi UTC không có hậu tố 'Z' -> ép chuẩn 'Z'
 * để quy đổi đúng giờ Việt Nam (+07:00) theo định dạng HH:mm:ss dd/MM/yyyy.
 */
export function formatUtcToVnDateTime(text, fallback = '-') {
  if (!text) return fallback;
  const raw = String(text).trim();

  if (/^\d{2}:\d{2}:\d{2}\s+\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    return raw;
  }

  let normalizedIso = raw.includes(' ') ? raw.replace(' ', 'T') : raw;
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalizedIso);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(normalizedIso) && !hasTimezone) {
    normalizedIso = `${normalizedIso}Z`;
  }

  const d = new Date(normalizedIso);
  if (Number.isNaN(d.getTime())) return raw;

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).format(d);
}

/** Trả về YYYY-MM-DD hoặc undefined (dùng cho query params). */
export function formatDateParam(val) {
  if (!val) return undefined;
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

/** Trả về YYYY-MM-DD hoặc null (dùng cho payload form). */
export function toDateOrNull(val) {
  if (!val) return null;
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const s = String(val).trim();
  return s ? s.slice(0, 10) : null;
}

/** Trả về YYYY-MM-DD, fallback hôm nay nếu rỗng/không hợp lệ. */
export function formatDateOnly(val) {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 10)
    : d.toISOString().slice(0, 10);
}

export function getTodayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

export function getCurrentTimeHHmm() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Kiểm tra thời điểm đăng nhập gần nhất có nằm trong cửa sổ trực tuyến hay không (mặc định 30 phút).
 */
export function isRecentlyOnline(value, windowMinutes = 30) {
  const d = parseVnDate(value);
  if (!d) return false;
  const diffMs = Date.now() - d.getTime();
  return diffMs >= -60_000 && diffMs <= windowMinutes * 60_000;
}

/**
 * Định dạng thời gian tương đối dễ đọc theo giờ Việt Nam:
 * "Vừa xong" / "15 phút trước" / "2 giờ trước" / "Hôm qua lúc 14:30" / "10/12/2026 08:15".
 * Chỉ trả về '—' khi chưa từng đăng nhập (value rỗng/null).
 */
export function formatRelativeVnTime(value, fallback = '—') {
  if (!value) return fallback;
  const d = parseVnDate(value);
  if (!d) return fallback;

  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;

  const parts = vnDateTimeFmt.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  const hhmm = `${get('hour')}:${get('minute')}`;
  const ddmmyyyy = `${get('day')}/${get('month')}/${get('year')}`;

  const nowParts = vnDateFmt.formatToParts(now);
  const nowGet = (t) => nowParts.find((p) => p.type === t)?.value || '';
  const todayStr = `${nowGet('day')}/${nowGet('month')}/${nowGet('year')}`;

  if (ddmmyyyy === todayStr) {
    const diffHours = Math.max(1, Math.floor(diffMin / 60));
    return `${diffHours} giờ trước`;
  }

  const yesterday = new Date(now.getTime() - 24 * 60 * 60_000);
  const yParts = vnDateFmt.formatToParts(yesterday);
  const yGet = (t) => yParts.find((p) => p.type === t)?.value || '';
  const yesterdayStr = `${yGet('day')}/${yGet('month')}/${yGet('year')}`;

  if (ddmmyyyy === yesterdayStr) {
    return `Hôm qua lúc ${hhmm}`;
  }

  return `${ddmmyyyy} ${hhmm}`;
}

/** Định dạng gọn HH:mm - DD/MM/YYYY cho phiên đăng nhập hiện tại. */
export function formatVnTimeDate(value, fallback = '—') {
  if (!value) return fallback;
  const d = parseVnDate(value);
  if (!d) return fallback;

  const parts = vnDateTimeFmt.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('hour')}:${get('minute')} - ${get('day')}/${get('month')}/${get('year')}`;
}