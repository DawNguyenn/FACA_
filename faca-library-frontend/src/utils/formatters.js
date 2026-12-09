// ============================================================================
// utils/formatters.js — Bo formatters dung chung toan he thong Frontend
// Thong nhat hien thi ngay gio, so luong ton kho, dung luong file & trang thai.
// ============================================================================
import { formatVnDate, formatVnDateTime } from './vnDateTime';

/** Format so luong (vd 12500 -> "12.500", fallback '-'). */
export function formatQuantity(value, fallback = '0') {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    if (Number.isNaN(n)) return String(value);
    return n.toLocaleString('vi-VN');
}

/** Format so thap phan gon (vd dung luong MB). */
export function formatFileSizeMb(mb) {
    if (mb === null || mb === undefined || Number.isNaN(Number(mb))) return '-';
    const val = Number(mb);
    if (val >= 1024) return `${(val / 1024).toFixed(2)} GB`;
    return `${val.toFixed(1)} MB`;
}

/** Chuan hoa hien thi chuoi rong thanh dau '-'. */
export function formatTextOrDash(value) {
    const s = value === null || value === undefined ? '' : String(value).trim();
    return s || '-';
}

/** Format ngay theo chuan VN (dd/MM/yyyy). */
export function formatDate(value, fallback = '-') {
    return formatVnDate(value, fallback);
}

/** Format ngay gio theo chuan VN (dd/MM/yyyy HH:mm). */
export function formatDateTime(value, fallback = '-') {
    return formatVnDateTime(value, fallback);
}

export { formatVnDate, formatVnDateTime };

export default {
    formatQuantity,
    formatFileSizeMb,
    formatTextOrDash,
    formatDate,
    formatDateTime,
    formatVnDate,
    formatVnDateTime,
};
