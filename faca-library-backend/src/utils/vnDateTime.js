const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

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

function formatVnDateTime(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value).trim());
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value.trim() : null;

  const parts = vnDateTimeFmt.formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

/** Lấy chuỗi ngày giờ hiện tại theo giờ VN (YYYY-MM-DD HH:mm:ss) */
function nowVnSqlString() {
  const parts = vnDateTimeFmt.formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

module.exports = {
  VN_TIMEZONE,
  formatVnDateTime,
  nowVnSqlString,
};