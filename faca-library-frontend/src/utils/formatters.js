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

/**
 * Lam sach chuoi hien thi tu DB/Staging:
 *  - Bo khoang trang thua, chuan hoa "" -> "
 *  - Bo dau " va dau , du thua o dau/cuoi chuoi (vd ',Dong bo Lab...' -> 'Dong bo Lab...')
 *  - Gom dau , , lien tiep
 */
export function cleanDisplayText(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/\r\n|\r|\n/g, ' ')
        .replace(/""/g, '"')
        .replace(/^[\s,"]+|[\s,"]+$/g, '')
        .replace(/,\s*,+/g, ', ')
        .trim();
}

/** Chuan hoa hien thi chuoi rong thanh dau '-'. */
export function formatTextOrDash(value) {
    const s = cleanDisplayText(value);
    return s || '-';
}

/**
 * Format gia tri chi co NGAY (date-only) sang 'DD/MM/YYYY' an toan, KHONG lech mui gio.
 * Ho tro '2026-09-27', '2026-09-27T00:00:00.000Z', '27/09/2026', Date object.
 * Tra ve fallback khi gia tri null/rong/khong hop le.
 */
export function formatDateOnly(value, fallback = '') {
    if (value === null || value === undefined || value === '') return fallback;

    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return fallback;
        const dd = String(value.getUTCDate()).padStart(2, '0');
        const mm = String(value.getUTCMonth() + 1).padStart(2, '0');
        const yyyy = value.getUTCFullYear();
        return `${dd}/${mm}/${yyyy}`;
    }

    const str = String(value).replace(/"/g, '').trim();
    if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'invalid date') {
        return fallback;
    }

    // YYYY-MM-DD hoac ISO '2026-09-27T00:00:00.000Z' -> cat truc tiep tranh lech UTC/+07:00
    const iso = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s].*)?$/);
    if (iso) {
        const yyyy = iso[1];
        const mm = iso[2].padStart(2, '0');
        const dd = iso[3].padStart(2, '0');
        return `${dd}/${mm}/${yyyy}`;
    }

    // Da o dang DD/MM/YYYY -> chuan hoa 2 chu so
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
        return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
    }

    return str;
}

/** Format ngay theo chuan VN (dd/MM/yyyy). */
export function formatDate(value, fallback = '-') {
    return formatDateOnly(value, fallback) || formatVnDate(value, fallback);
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
