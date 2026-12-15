import { useEffect } from 'react';
import { FileText, X } from 'lucide-react';
import { formatDateOnly, cleanDisplayText } from '../../utils/formatters';
import { isDateColumn, NUMERIC_COLS } from './warehouseConfig';

const SYSTEM_KEYS = new Set(['__rid', '_stagingid']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/;

/**
 * RecordDetailDrawer — Ngăn kéo trượt phải hiển thị đầy đủ 100% các trường thông tin
 * của bản ghi (bao gồm các cột đã ẩn khỏi bảng gọn), bố cục 2 cột Nhãn — Giá trị,
 * dùng tabular-nums cho số liệu/ngày tháng và '—' cho trường trống.
 */
export default function RecordDetailDrawer({
    record,
    columns = [],
    labelFor = (c) => c,
    title = 'Chi tiết bản ghi',
    subtitle = '',
    onClose,
}) {
    useEffect(() => {
        if (!record) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [record, onClose]);

    if (!record) return null;

    const recordKeys = Object.keys(record).filter(
        (k) => !SYSTEM_KEYS.has(String(k).toLowerCase()),
    );
    const colList = Array.isArray(columns) ? columns : [];
    const orderedKeys = [];
    const seen = new Set();

    const pushKey = (k) => {
        const lk = String(k).toLowerCase();
        if (seen.has(lk)) return;
        seen.add(lk);
        const real = recordKeys.find((rk) => String(rk).toLowerCase() === lk) || k;
        orderedKeys.push(real);
    };

    colList.forEach(pushKey);
    recordKeys.forEach(pushKey);

    const entries = orderedKeys
        .filter((k) => String(k).toLowerCase() !== 'stagingid')
        .map((k) => [k, record[k]]);

    const formatCellValue = (key, value) => {
        if (value === null || value === undefined || value === '') return null;
        const raw = cleanDisplayText(value);
        if (!raw) return null;

        if (isDateColumn(key) || ISO_DATE_RE.test(raw)) {
            const formatted = formatDateOnly(raw, '');
            return formatted || raw;
        }
        if (NUMERIC_COLS.has(key) && !Number.isNaN(Number(raw))) {
            return Number(raw).toLocaleString('en-US');
        }
        return raw;
    };

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div
                className="flex h-full w-full max-w-[640px] flex-col border-l border-slate-200 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <FileText size={18} />
                        </span>
                        <div className="min-w-0">
                            <h2 className="m-0 truncate text-base font-bold text-slate-900">
                                {title}
                            </h2>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                {subtitle && <span className="font-medium text-slate-700">{subtitle}</span>}
                                {subtitle && <span aria-hidden="true">·</span>}
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {entries.length} trường thông tin
                                </span>
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Đóng"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body: Lưới 2 cột Nhãn — Giá trị hiển thị 100% trường */}
                <div className="flex-1 overflow-y-auto px-5 py-4">
                    {entries.length === 0 ? (
                        <div className="py-12 text-center text-sm text-slate-400">
                            Bản ghi không có dữ liệu.
                        </div>
                    ) : (
                        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {entries.map(([key, value]) => {
                                const display = formatCellValue(key, value);
                                const label = labelFor(key) || key;
                                const isNumericOrDate =
                                    NUMERIC_COLS.has(key) || isDateColumn(key);
                                return (
                                    <div
                                        key={key}
                                        className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5"
                                    >
                                        <dt
                                            className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                                            title={label}
                                        >
                                            {label}
                                        </dt>
                                        <dd
                                            className={`mt-1 mb-0 break-words text-sm font-medium ${
                                                display ? 'text-slate-900' : 'text-slate-400'
                                            }`}
                                            style={
                                                isNumericOrDate
                                                    ? { fontVariantNumeric: 'tabular-nums' }
                                                    : undefined
                                            }
                                        >
                                            {display ?? '—'}
                                        </dd>
                                    </div>
                                );
                            })}
                        </dl>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-8 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 cursor-pointer"
                    >
                        Đóng
                    </button>
                </div>
            </div>
        </div>
    );
}
