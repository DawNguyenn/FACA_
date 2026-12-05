import { useCallback, useEffect, useLayoutEffect, useRef, useState, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownAZ, ArrowDownZA, Loader2, Search, X } from 'lucide-react';
import { fetchDistinctColumnValues } from '../../services/warehouseService';
import { isDateColumn, isNumericLikeColumn } from './warehouseConfig';

export const FILTER_EMPTY_LABEL = '(Trống)';

/**
 * ColumnFilterMenu — Pop-over Filter & Sort kiểu Excel cho 1 header cột.
 * Phần 1: Sort A→Z / Z→A (nhãn tự đổi theo Text/Date/Numeric).
 * Phần 2: search box + Chọn tất cả + unique values (checkbox) + Áp dụng/Xóa lọc.
 *
 * Popover được render qua PORTAL vào <body> với position:fixed (neo theo nút phễu
 * `anchorRef`) để KHÔNG bị header cell của react-data-grid (overflow: clip) cắt mất
 * khi dùng trên bảng nhập liệu Edit Warehouse.
 *
 * Props dành riêng cho dữ liệu phía CLIENT (Edit Warehouse):
 *  - loadValues: (column, search) => [{ value, count }] — tính giá trị riêng biệt từ
 *    dữ liệu đang có trên client. Truyền hàm này thì KHÔNG gọi API.
 *  - anchorRef : ref của nút phễu, dùng để định vị popover.
 */
export default function ColumnFilterMenu(props) {
    const { source, column, label, sortBy, sortDir, onSort, loadValues, anchorRef } = props;
    const { activeValues, filters, onApply, onClear, onClose } = props;
    const panelRef = useRef(null);
    const [search, setSearch] = useState('');
    const [debounced, setDebounced] = useState('');
    const [values, setValues] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [checked, setChecked] = useState(() => new Set((activeValues || []).map(String)));
    const [initialized, setInitialized] = useState(false);

    const isSorted = sortBy === column;
    const isDate = isDateColumn(column);
    // isNumericLikeColumn phủ cả STT/Error_No/*_Qty của Lab (không chỉ NUMERIC_COLS kho)
    const isNumeric = isNumericLikeColumn(column);
    const ascLabel = isDate ? 'Cũ nhất → Mới nhất' : isNumeric ? 'Nhỏ → Lớn' : 'Sắp xếp từ A đến Z';
    const descLabel = isDate ? 'Mới nhất → Cũ nhất' : isNumeric ? 'Lớn → Nhỏ' : 'Sắp xếp từ Z đến A';

    useEffect(() => {
        const t = setTimeout(() => setDebounced(search.trim()), 300);
        return () => clearTimeout(t);
    }, [search]);

    useEffect(() => {
        const onDown = (e) => { if (panelRef.current && !panelRef.current.contains(e.target)) onClose(); };
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [onClose]);

    useEffect(() => {
        let cancelled = false;
        // Có loadValues => lấy giá trị riêng biệt từ dữ liệu ĐANG CÓ TRÊN CLIENT
        // (Edit Warehouse); ngược lại gọi API đọc từ SQL Server (bảng xem).
        const request = loadValues
            ? () => Promise.resolve(loadValues(column, debounced))
            : () => fetchDistinctColumnValues(source, column, { search: debounced, filters });
        request()
            .then((res) => {
                if (cancelled) return;
                // Hai nguồn dữ liệu trả về HAI KIỂU KHÁC NHAU:
                //  - loadValues (bảng nhập liệu Edit Warehouse): trả về MẢNG [{value,count}] trực tiếp.
                //  - fetchDistinctColumnValues (bảng xem): trả về OBJECT {success, values, message}.
                // Chuẩn hoá về 1 dạng trước khi đọc, nếu không sẽ rơi vào nhánh lỗi
                // "Không tải được danh sách giá trị" dù loadValues đã trả dữ liệu đúng.
                const list = Array.isArray(res)
                    ? res
                    : (res && res.success ? (res.values || []) : null);
                if (list) {
                    setError(null);
                    setValues(list);
                    if (!initialized && !(activeValues && activeValues.length)) {
                        setChecked(new Set(list.map((v) => String(v.value ?? ''))));
                    }
                    setInitialized(true);
                } else setError((res && res.message) || 'Không tải được danh sách giá trị.');
            })
            .catch((err) => { if (!cancelled) setError(err?.response?.data?.message || err.message || 'Không tải được.'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [source, column, debounced, loadValues]); // eslint-disable-line react-hooks/exhaustive-deps

    const displayOf = (v) => (String(v ?? '') === '' ? FILTER_EMPTY_LABEL : String(v));
    const allChecked = values.length > 0 && values.every((v) => checked.has(String(v.value ?? '')));
    const toggleAll = () => {
        if (allChecked) setChecked(new Set());
        else setChecked(new Set(values.map((v) => String(v.value ?? ''))));
    };
    const toggleOne = (val) => {
        const key = String(val ?? '');
        setChecked((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };
    const handleApply = () => {
        const allVals = new Set(values.map((v) => String(v.value ?? '')));
        const isFull = values.length > 0 && [...allVals].every((v) => checked.has(v));
        // onApply(col, values) — PHẢI truyền kèm tên cột (viewer: setColumnFilter/clearColumnFilter),
        // nếu thiếu cột thì filter sẽ không bao giờ được set (lỗi "Áp dụng mà bảng không đổi").
        onApply(column, isFull ? null : [...checked]);
        onClose();
    };

    return (
        <FilterPanelView
            ref={panelRef}
            label={label}
            isSorted={isSorted}
            sortDir={sortDir}
            ascLabel={ascLabel}
            descLabel={descLabel}
            onSort={onSort}
            column={column}
            onClose={onClose}
            search={search}
            setSearch={setSearch}
            toggleAll={toggleAll}
            allChecked={allChecked}
            checked={checked}
            values={values}
            loading={loading}
            error={error}
            displayOf={displayOf}
            toggleOne={toggleOne}
            handleApply={handleApply}
            onClear={onClear}
            anchorRef={anchorRef}
        />
    );
}

const FilterPanelView = forwardRef(function PanelView(
    { label, isSorted, sortDir, ascLabel, descLabel, onSort, column, onClose,
        search, setSearch, toggleAll, allChecked, checked, values,
        loading, error, displayOf, toggleOne, handleApply, onClear, anchorRef },
    ref,
) {
    // ===== Định vị popover (portal + position: fixed) =====
    // Đo panel rồi kẹp trong khung nhìn: canh giữa nút phễu, hết chỗ bên dưới thì bung lên trên.
    // `pos = null` => chưa đo xong -> ẩn panel để tránh tình trạng popover "nhảy" vị trí.
    const [pos, setPos] = useState(null);

    const reposition = useCallback(() => {
        const el = ref.current;
        if (!el) return;
        const W = 256;   // w-64
        const H = el.offsetHeight;
        const GAP = 4;
        const anchor = anchorRef && anchorRef.current;
        const rect = anchor ? anchor.getBoundingClientRect() : null;
        const center = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
        let top = rect ? rect.bottom + GAP : Math.max(8, window.innerHeight / 3);
        if (top + H > window.innerHeight - 8) {
            const above = (rect ? rect.top : window.innerHeight / 3) - GAP - H;
            top = above > 8 ? above : Math.max(8, window.innerHeight - H - 8);
        }
        const left = Math.max(8, Math.min(center - W / 2, window.innerWidth - W - 8));
        setPos({ left, top });
    }, [anchorRef, ref]);

    // Đo lại khi nội dung panel đổi (list vừa tải xong dài thêm, hoặc gõ ô tìm kiếm)
    useLayoutEffect(() => { reposition(); }, [reposition, loading, values.length]);

    // Cuộn trang / cuộn trong grid (capture để bắt được scroll của phần tử con) / đổi
    // kích thước cửa sổ -> popover bám theo nút phễu thay vì nằm lại chỗ cũ.
    useEffect(() => {
        const onScroll = () => reposition();
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onScroll);
        return () => {
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onScroll);
        };
    }, [reposition]);

    const panelStyle = pos
        ? { position: 'fixed', left: pos.left, top: pos.top, width: 256, zIndex: 80 }
        : { position: 'fixed', left: -9999, top: 0, width: 256, zIndex: 80, visibility: 'hidden' };

    return createPortal((
        <div ref={ref} role="menu" aria-label={'Lọc và sắp xếp cột ' + label}
            style={panelStyle}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-slate-700 shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="border-b border-slate-100 p-1.5">
                <button type="button" onClick={() => { onSort(column, 'asc'); onClose(); }} title={ascLabel}
                    className={'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium normal-case transition hover:bg-slate-100' + (isSorted && sortDir === 'asc' ? ' bg-emerald-50 text-emerald-700' : '')}>
                    <ArrowDownAZ size={14} className="shrink-0 text-slate-500" />
                    <span>🔼 {ascLabel}</span>
                </button>
                <button type="button" onClick={() => { onSort(column, 'desc'); onClose(); }} title={descLabel}
                    className={'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium normal-case transition hover:bg-slate-100' + (isSorted && sortDir === 'desc' ? ' bg-emerald-50 text-emerald-700' : '')}>
                    <ArrowDownZA size={14} className="shrink-0 text-slate-500" />
                    <span>🔽 {descLabel}</span>
                </button>
            </div>
            <div className="p-2">
                <div className="relative mb-1.5">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm giá trị..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs outline-none focus:border-emerald-500 focus:bg-white" />
                    {search && (
                        <button type="button" onClick={() => setSearch('')} aria-label="Xoá tìm kiếm"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600">
                            <X size={13} />
                        </button>
                    )}
                </div>
                <button type="button" onClick={toggleAll}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold transition hover:bg-slate-100">
                    <input type="checkbox" checked={allChecked} readOnly className="h-3.5 w-3.5 accent-emerald-600" />
                    Chọn tất cả
                    <span className="ml-auto font-normal text-slate-400">{checked.size}/{values.length}</span>
                </button>
                <div className="mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-100">
                    {loading ? (
                        <p className="flex items-center gap-1.5 px-3 py-4 text-xs text-slate-400">
                            <Loader2 size={13} className="animate-spin" /> Đang tải giá trị...
                        </p>
                    ) : error ? (
                        <p className="px-3 py-4 text-xs text-red-500">{error}</p>
                    ) : values.length === 0 ? (
                        <p className="px-3 py-4 text-xs text-slate-400">Không có giá trị nào.</p>
                    ) : (
                        <ul className="py-1">
                            {values.map(({ value, count }) => {
                                const key = String(value ?? '');
                                return (
                                    <li key={key === '' ? '__empty' : key}>
                                        <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs transition hover:bg-slate-50">
                                            <input type="checkbox" checked={checked.has(key)} onChange={() => toggleOne(value)} className="h-3.5 w-3.5 shrink-0 accent-emerald-600" />
                                            <span className={'min-w-0 flex-1 truncate font-mono' + (key === '' ? ' italic text-slate-400' : '')} title={displayOf(value)}>
                                                {displayOf(value)}
                                            </span>
                                            <span className="shrink-0 text-[11px] text-slate-400">({count})</span>
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
                <div className="mt-2 flex gap-1.5">
                    <button type="button" onClick={handleApply}
                        className="flex-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700">
                        Áp dụng
                    </button>
                    <button type="button" onClick={() => { onClear(column); onClose(); }}
                        className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50">
                        Xóa lọc
                    </button>
                </div>
            </div>
        </div>
    ), document.body);
});

