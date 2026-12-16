/**
 * Cấu hình & helper dùng chung cho Nhật ký chỉnh sửa (Audit Log).
 */

export const ACTION_META = {
    INSERT: { label: 'Thêm mới', cls: 'bg-emerald-100 text-emerald-700 ring-emerald-200' },
    CREATE: { label: 'Thêm mới', cls: 'bg-emerald-100 text-emerald-700 ring-emerald-200' },
    IMPORT: { label: 'Nhập từ Excel', cls: 'bg-indigo-100 text-indigo-700 ring-indigo-200' },
    UPDATE: { label: 'Cập nhật', cls: 'bg-sky-100 text-sky-700 ring-sky-200' },
    DELETE: { label: 'Xóa', cls: 'bg-red-100 text-red-700 ring-red-200' },
    BULK_DELETE: { label: 'Xóa hàng loạt', cls: 'bg-red-100 text-red-700 ring-red-200' },
    BULK_UPDATE: { label: 'Lưu hàng loạt', cls: 'bg-violet-100 text-violet-700 ring-violet-200' },
    BULK_SAVE: { label: 'Lưu hàng loạt', cls: 'bg-violet-100 text-violet-700 ring-violet-200' },
    RESTORE: { label: 'Khôi phục', cls: 'bg-teal-100 text-teal-700 ring-teal-200' },
};

export const DEFAULT_ACTION_META = {
    label: 'Khác',
    cls: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export const getActionMeta = (actionType) => ACTION_META[actionType] || DEFAULT_ACTION_META;

export const ACTION_OPTIONS = [
    { value: 'INSERT', label: 'Thêm mới' },
    { value: 'UPDATE', label: 'Cập nhật' },
    { value: 'DELETE', label: 'Xóa' },
    { value: 'BULK_UPDATE', label: 'Lưu hàng loạt' },
    { value: 'RESTORE', label: 'Khôi phục' },
];

const AUDIT_TZ = 'Asia/Ho_Chi_Minh';
const auditDateFmt = new Intl.DateTimeFormat('vi-VN', {
    timeZone: AUDIT_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});

export function formatAuditDate(value) {
    if (!value) return '—';
    let raw = value;
    if (raw instanceof Date) raw = raw.toISOString();
    if (
        typeof raw === 'string'
        && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)
    ) {
        raw = `${raw.replace(' ', 'T')}+07:00`;
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(value);
    const parts = auditDateFmt.formatToParts(d);
    const g = (t) => (parts.find((p) => p.type === t) || {}).value || '';
    return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}:${g('second')}`;
}

export const truncateValue = (v, max = 60) => {
    const s = v === null || v === undefined ? '' : String(v);
    return s.length > max ? `${s.slice(0, max)}…` : s;
};

export const safeJsonParse = (s) => {
    if (typeof s !== 'string') return s;
    try {
        return JSON.parse(s);
    } catch {
        return s;
    }
};

/** Chuẩn hóa tên người chỉnh sửa; nếu chỉ có `sa` thì hiển thị rõ `Hệ thống (sa)`. */
export function resolveActorName(log) {
    if (!log || typeof log !== 'object') return '—';
    const named =
        log.changed_by_name
        || log.full_name
        || log.actor_name
        || log.updated_by_name
        || log.user_name
        || '';
    const cleanNamed = String(named).trim();
    if (cleanNamed && cleanNamed.toLowerCase() !== 'sa') return cleanNamed;

    const fallback = String(log.changed_by || '').trim();
    if (!fallback) return '—';
    if (fallback.toLowerCase() === 'sa') return 'Hệ thống (sa)';
    return fallback;
}

/** Chuẩn hóa địa chỉ IP hiển thị. */
export function resolveIpAddress(log) {
    if (!log || typeof log !== 'object') return '—';
    const raw = String(log.ip_address || log.client_ip || '').trim();
    if (!raw) return '—';
    if (raw === '::1' || raw === '::ffff:127.0.0.1') return '127.0.0.1';
    return raw;
}

export const toDisplay = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return String(v);

    if (typeof v === 'string') {
        const trimmed = v.trim();
        if (
            (trimmed.startsWith('{') && trimmed.endsWith('}'))
            || (trimmed.startsWith('[') && trimmed.endsWith(']'))
        ) {
            try {
                return JSON.parse(trimmed);
            } catch {
                return v;
            }
        }
        return v;
    }

    return v;
};

const toComparableText = (v) => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        return String(v);
    }
    if (Array.isArray(v)) {
        return v.map(toComparableText).filter(Boolean).join(', ');
    }
    if (typeof v === 'object') {
        if (v.LotCode || v.InventoryLotID != null) {
            const code = v.LotCode || `Lot #${v.InventoryLotID}`;
            const qtyParts = ['StockQty', 'ShipmentQty', 'DefectQty', 'InAnalysisQty', 'ScrappedQty', 'IQAScrapQty']
                .filter((k) => v[k] !== undefined && v[k] !== null && v[k] !== '')
                .map((k) => `${k}=${v[k]}`);
            return qtyParts.length ? `${code} (${qtyParts.join(', ')})` : code;
        }
        try {
            return JSON.stringify(v);
        } catch {
            return '[Object]';
        }
    }
    return String(v);
};

function buildDiffFromSnapshots(prevObj, nextObj) {
    const prev = prevObj && typeof prevObj === 'object' ? prevObj : {};
    const next = nextObj && typeof nextObj === 'object' ? nextObj : {};
    const keys = Array.from(new Set([...Object.keys(prev), ...Object.keys(next)]));

    const changed = [];
    const all = [];

    for (const key of keys) {
        const oldVal = toDisplay(prev[key]);
        const newVal = toDisplay(next[key]);
        const item = { field: key, old: oldVal, new: newVal };
        all.push(item);
        if (toComparableText(oldVal) !== toComparableText(newVal)) {
            changed.push(item);
        }
    }

    return changed.length > 0 ? changed : all;
}

export const normalizeDiff = (arr) => arr
    .filter((c) => c && c.field != null)
    .map((c) => ({
        field: String(c.field),
        old: toDisplay(c.old),
        new: toDisplay(c.new),
    }));

export const toEntries = (obj) => {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).map(([field, value]) => ({
        field,
        value: toDisplay(value),
    }));
};

export function parseChanges(changesJson) {
    if (!changesJson) return [];
    let data = changesJson;
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            return [{ field: 'nội dung', old: changesJson, new: '' }];
        }
    }
    if (Array.isArray(data)) return normalizeDiff(data);
    if (data && typeof data === 'object') {
        const prevSnap = data.old ?? data.before ?? null;
        const nextSnap = data.new ?? data.after ?? null;
        if ((prevSnap && typeof prevSnap === 'object') || (nextSnap && typeof nextSnap === 'object')) {
            return buildDiffFromSnapshots(prevSnap, nextSnap);
        }
        return Object.entries(data).map(([field, value]) => ({
            field,
            old: '',
            new: toDisplay(value),
        }));
    }
    return [];
}

export function parseChangeDetail(changesJson) {
    if (!changesJson) return { kind: 'empty' };
    let data = changesJson;
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            return { kind: 'raw', text: changesJson };
        }
    }
    if (Array.isArray(data)) {
        const isRowSnapshotArray = data.length > 0 && data.every((item) => item && typeof item === 'object' && item.field == null);
        if (isRowSnapshotArray) {
            return {
                kind: 'bulk',
                summary: { mode: 'sync', deleted_count: data.length, rowsDeleted: data.length },
                changes: data.map((row, idx) => ({
                    type: 'DELETE',
                    row_identifier: row.StagingID != null ? `Row #${row.StagingID}` : `Dòng #${idx + 1}`,
                    data: row,
                })),
                truncated: false,
            };
        }
        return { kind: 'diff', entries: normalizeDiff(data) };
    }
    if (data && typeof data === 'object') {
        if (data.restored_audit_id != null && (data.mode === 'DELETE' || data.mode === 'UPDATE')) {
            if (data.mode === 'DELETE' && data.row && typeof data.row === 'object') {
                return { kind: 'restore', mode: 'DELETE', sourceId: data.restored_audit_id, row: toEntries(data.row) };
            }
            if (data.mode === 'UPDATE' && Array.isArray(data.diff)) {
                return { kind: 'restore', mode: 'UPDATE', sourceId: data.restored_audit_id, entries: normalizeDiff(data.diff) };
            }
            if (Array.isArray(data.changes)) {
                return {
                    kind: 'restore',
                    mode: data.mode === 'UPDATE' ? 'UPDATE' : 'DELETE',
                    sourceId: data.restored_audit_id,
                    bulk: { summary: data.summary || {}, changes: data.changes, truncated: !!data.truncated },
                };
            }
        }
        if (data.summary && Array.isArray(data.changes)) {
            return { kind: 'bulk', summary: data.summary, changes: data.changes, truncated: !!data.truncated };
        }
        const prevSnap = data.old ?? data.before ?? null;
        const nextSnap = data.new ?? data.after ?? null;
        if ((prevSnap && typeof prevSnap === 'object') || (nextSnap && typeof nextSnap === 'object')) {
            return { kind: 'diff', entries: buildDiffFromSnapshots(prevSnap, nextSnap) };
        }
        return { kind: 'row', entries: toEntries(data) };
    }
    return { kind: 'raw', text: String(data) };
}

export function isRestorableLog(log) {
    if (!log || log.restored_at) return false;
    const isDeleteAction = log.action_type === 'DELETE' || log.action_type === 'BULK_DELETE';
    if (!isDeleteAction && log.action_type !== 'UPDATE') return false;
    const detail = parseChangeDetail(log.changes_json);
    if (detail.kind === 'bulk') {
        if (detail.truncated || !detail.changes.length) return false;
        const s = detail.summary || {};
        if (String(s.mode || '') === 'replace') return false;
        if (isDeleteAction) {
            return detail.changes.every((c) => c && c.type === 'DELETE' && c.data && Object.keys(c.data).length > 0);
        }
        return detail.changes.every(
            (c) => c && c.type === 'UPDATE'
                && Array.isArray(c.fields) && c.fields.length > 0
                && /#\d+/.test(String(c.row_identifier || '')),
        );
    }
    if (!/^\d+$/.test(String(log.record_id || ''))) return false;
    if (isDeleteAction) return detail.kind === 'row' && detail.entries.length > 0;
    return detail.kind === 'diff' && detail.entries.length > 0;
}

export function parseRestoredIndexes(value) {
    let d = value;
    if (typeof d === 'string') {
        try {
            d = JSON.parse(d);
        } catch {
            return [];
        }
    }
    return Array.isArray(d) ? d.filter((n) => Number.isInteger(n) && n >= 0) : [];
}