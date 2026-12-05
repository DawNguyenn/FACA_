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