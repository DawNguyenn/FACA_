import { FileText, X } from 'lucide-react';
import ModalShell from '../admin/ModalShell';
import { formatDateOnly, cleanDisplayText } from '../../utils/formatters';
import { isDateColumn } from './warehouseConfig';

/**
 * RecordDetailModal — Hiển thị danh sách CHI TIẾT bản ghi dữ liệu (Record Detail View).
 *
 * Yêu cầu UI/UX:
 *  - Render TOÀN BỘ mảng thuộc tính Object.entries(record) — KHÔNG dùng
 *    slice(0, 12) / limit, KHÔNG rút gọn bằng "..." hay "(+12 trường khác)".
 *  - Vùng container chứa bảng có max-height cố định (max-h-[70vh]) + overflow-y-auto
 *    để cuộn xem trọn vẹn 13+ trường mà không tràn màn hình.
 *  - Nút "Xem đầy đủ (N cột)" mở modal này và render toàn bộ key-value ngay lập tức.
 *
 * @param {{record: Object|null, columns?: string[], labelFor?: (col:string)=>string,
 *          title?: string, subtitle?: string, onClose: Function}} props
 */
export default function RecordDetailModal({
    record,
    columns = [],
    labelFor = (c) => c,
    title = 'Chi tiết bản ghi',
    subtitle = '',
    onClose,
}) {
    if (!record) return null;

    // Toàn bộ trường: hợp nhất key THẬT có trong record (DB trả về) + columns (schema),
    // khử trùng lặp theo tên (không phân biệt hoa/thường), KHÔNG slice/limit,
    // KHÔNG rút gọn "..." hay "(+N trường khác)" — đảm bảo đủ 25 cột.
    // (Fix gốc: backend từng fallback NPI_COLUMNS 23 cột cứng + audit cắt 12 trường/dòng.)
    const SYSTEM_KEYS = new Set(['__rid', '_stagingid']);
    const recordKeys = Object.keys(record).filter((k) => !SYSTEM_KEYS.has(String(k).toLowerCase()));
    const colList = Array.isArray(columns) ? columns : [];
    const orderedKeys = [];
    const seen = new Set();
    const pushKey = (k) => {
        const lk = String(k).toLowerCase();
        if (seen.has(lk)) return;
        seen.add(lk);
        // Giữ đúng casing của key thật trong record (nếu có), fallback sang tên cột schema
        const real = recordKeys.find((rk) => String(rk).toLowerCase() === lk) || k;
        orderedKeys.push(real);
    };
    // 1. Mọi key thật có trong record (DB) — nguồn chân lý cho đủ 25 cột
    recordKeys.forEach(pushKey);
    // 2. Bổ sung cột schema chưa xuất hiện trong record (hiện "(trống)")
    colList.forEach(pushKey);
    const entries = orderedKeys.map((k) => [k, record[k]]);

    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/;

    const formatValue = (key, value) => {
        if (value === null || value === undefined || value === '') {
            return <span className="italic text-slate-400">(trống)</span>;
        }
        const raw = cleanDisplayText(value);
        if (!raw) {
            return <span className="italic text-slate-400">(trống)</span>;
        }
        if (isDateColumn(key) || ISO_DATE_RE.test(raw)) {
            const formatted = formatDateOnly(raw, '');
            if (!formatted) return <span className="italic text-slate-400">(trống)</span>;
            return <span className="whitespace-pre-wrap break-all">{formatted}</span>;
        }
        return <span className="whitespace-pre-wrap break-all">{raw}</span>;
    };

    return (
        <ModalShell size="lg" onClose={onClose}>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                    <FileText size={20} />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold text-slate-900">{title}</h2>
                    {subtitle && (
                        <p className="mt-0.5 truncate font-mono text-xs text-slate-500" title={subtitle}>
                            {subtitle}
                        </p>
                    )}
                    <p className="mt-1 text-xs text-slate-500">
                        Tổng cộng <b className="text-slate-800">{entries.length}</b> trường / cột
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Đóng"
                    className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                >
                    <X size={18} />
                </button>
            </div>

            {/* Vùng bảng chi tiết: max-height cố định + scrollbar — render TOÀN BỘ entries */}
            <div className="mt-4 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full overflow-hidden rounded-xl border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                            <th className="w-[38%] px-3 py-2 text-left font-semibold">Trường (Field Name)</th>
                            <th className="px-3 py-2 text-left font-semibold">Giá trị (Value)</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                        {entries.map(([key, value]) => (
                            <tr key={key} className="transition hover:bg-slate-50/70">
                                <td className="bg-slate-50 px-3 py-2 align-top font-mono font-bold break-words text-slate-700">
                                    {key}
                                    {labelFor(key) !== key && (
                                        <span className="mt-0.5 block font-sans text-[11px] font-normal text-slate-500">
                                            {labelFor(key)}
                                        </span>
                                    )}
                                </td>
                                <td className="px-3 py-2 align-top font-mono text-slate-800">
                                    {formatValue(key, value)}
                                </td>
                            </tr>
                        ))}
                        {entries.length === 0 && (
                            <tr>
                                <td colSpan={2} className="px-3 py-6 text-center text-slate-400">
                                    Bản ghi không có dữ liệu.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="mt-4 flex justify-end">
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
                >
                    Đóng
                </button>
            </div>
        </ModalShell>
    );
}
