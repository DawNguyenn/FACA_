import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Filter } from 'lucide-react';
import ColumnFilterMenu from './ColumnFilterMenu';
import { isDateColumn, nextSortDir } from './warehouseConfig';

/**
 * ColumnSortHeader — header cột có logic Sắp xếp (và tuỳ chọn Filter & Sort kiểu Excel
 * popover) dùng chung cho WarehouseRowsTable (bảng xem, sort + lọc server-side)
 * và WarehouseDataGrid (bảng nhập liệu Edit Warehouse, sort + lọc client-side).
 *
 * Props:
 *  - column: tên cột SQL
 *  - label : nhãn hiển thị của cột
 *  - sortBy / sortDir: trạng thái sort hiện tại của bảng
 *  - onSort: (col, dir) => void — component LUÔN truyền hướng tường minh (đã tính toggle)
 *  - tone: 'dark' (header nền navy #17375E của bảng xem) | 'light' (header react-data-grid)
 *  - source + filters + onApplyFilter + onClearFilter: nguồn dữ liệu + bộ lọc của bảng xem
 *    (lấy giá trị riêng biệt qua API). Bảng nhập liệu dùng `loadValues` thay cho `source`.
 *  - loadValues: (column, search) => [{ value, count }] — tính giá trị riêng biệt từ dữ
 *    liệu ĐANG CÓ TRÊN CLIENT (Edit Warehouse); truyền thì không gọi API.
 *    Chỉ cần có (source | loadValues) + onApplyFilter + onClearFilter là hiện nút phễu.
 *    Popover render qua portal nên không bị header cell của react-data-grid cắt.
 *  - menuOpen / onMenuToggle(next: boolean): điều khiển popover từ bên ngoài
 *    (bảng xem muốn chỉ 1 cột mở menu tại 1 thời điểm; bỏ trống = component tự quản lý)
 */
export default function ColumnSortHeader({
    column,
    label,
    sortBy = '',
    sortDir = 'asc',
    onSort,
    enableHeaderSort = true,
    tone = 'dark',
    source = '',
    filters = {},
    onApplyFilter,
    onClearFilter,
    loadValues,
    menuOpen,
    onMenuToggle,
}) {
    const [internalOpen, setInternalOpen] = useState(false);
    // Neo popover vào đúng nút phễu của cột này (popover render qua portal ra <body>)
    const filterBtnRef = useRef(null);

    const isSorted = sortBy === column;
    const hasFilter = Boolean(filters[column]);
    const open = typeof menuOpen === 'boolean' ? menuOpen : internalOpen;
    const toggleMenu = () => {
        if (typeof onMenuToggle === 'function') onMenuToggle(!open);
        else setInternalOpen((v) => !v);
    };
    const closeMenu = () => {
        if (typeof onMenuToggle === 'function') onMenuToggle(false);
        else setInternalOpen(false);
    };

    // Tông màu khớp với container: 'dark' = th nền navy (bảng xem), 'light' = rdg header
    const sortBtnTone = tone === 'dark'
        ? `hover:bg-white/15 ${isSorted ? 'bg-white/20 text-white' : 'text-white'}`
        : `hover:bg-slate-100 ${isSorted ? 'bg-slate-100 text-slate-900' : 'text-slate-700'}`;
    const idleIconTone = tone === 'dark' ? 'text-white opacity-40' : 'text-slate-400';
    const filterBtnTone = tone === 'dark'
        ? (hasFilter ? 'text-emerald-300 hover:text-emerald-200' : 'text-white/50 hover:text-white')
        : (hasFilter ? 'text-emerald-600 hover:text-emerald-700' : 'text-slate-400 hover:text-slate-600');

    // Có (source cho bảng xem | loadValues cho bảng nhập liệu) + 2 handler lọc là được phép lọc
    const filterable = typeof onApplyFilter === 'function' && typeof onClearFilter === 'function'
        && (Boolean(source) || typeof loadValues === 'function');

    return (
        <span className={`relative flex min-w-0 flex-1 items-center justify-between ${enableHeaderSort ? 'gap-1.5 px-1' : 'gap-1 px-0.5'}`}>
            {enableHeaderSort ? (
                <button
                    type="button"
                    onClick={() => onSort && onSort(column, nextSortDir(column, sortBy, sortDir))}
                    title={
                        isSorted
                            ? (sortDir === 'asc'
                                ? 'Đang sắp xếp tăng dần — bấm để giảm dần'
                                : 'Đang sắp xếp giảm dần — bấm để tăng dần')
                            : (isDateColumn(column)
                                ? 'Bấm để sắp xếp theo NGÀY (mới nhất lên đầu)'
                                : 'Bấm để sắp xếp theo cột này')
                    }
                    className={`inline-flex min-w-0 items-center gap-1 rounded px-2 py-1 transition ${sortBtnTone}`}
                >
                    <span className="truncate">{label}</span>
                    {isSorted ? (
                        sortDir === 'asc'
                            ? <ArrowUp className="h-3 w-3 shrink-0" />
                            : <ArrowDown className="h-3 w-3 shrink-0" />
                    ) : (
                        <ArrowUpDown className={`h-3 w-3 shrink-0 ${idleIconTone}`} />
                    )}
                </button>
            ) : (
                <span
                    className={`min-w-0 flex-1 truncate py-0.5 text-left font-bold cursor-default select-none ${tone === 'dark' ? 'text-white' : 'text-slate-700'}`}
                    title={label}
                >
                    {label}
                </span>
            )}

            {/* Nút mở popover Filter & Sort (kiểu Excel) — tách khỏi nút sort để bấm phễu không sort nhầm.
                onMouseDown stopPropagation: chặn document mousedown listener của popover đang mở
                (cột khác) tự đóng ngay trước khi click kịp toggle. */}
            {filterable && (
                <>
                    <button
                        type="button"
                        ref={filterBtnRef}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={toggleMenu}
                        title={hasFilter
                            ? `Bộ lọc cột ${label} — đang lọc ${filters[column]?.length || 0} giá trị. Bấm để sửa bộ lọc.`
                            : `Bộ lọc cột ${label} (kiểu Excel)`}
                        aria-label={`Bộ lọc cột ${label}`}
                        aria-expanded={open}
                        className={`group inline-flex shrink-0 rounded p-1 align-middle transition ${enableHeaderSort ? 'ml-1' : ''} ${tone === 'dark' ? 'hover:bg-white/20' : 'hover:bg-slate-100'} ${open ? (tone === 'dark' ? 'bg-white/20' : 'bg-slate-100') : ''}`}
                    >
                        <Filter className={`h-3.5 w-3.5 shrink-0 transition ${hasFilter ? 'text-amber-500' : `${filterBtnTone} opacity-50 group-hover:opacity-100`}`} />
                    </button>
                    {open && (
                        <ColumnFilterMenu
                            source={source}
                            column={column}
                            label={label}
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                            loadValues={loadValues}
                            anchorRef={filterBtnRef}
                            activeValues={filters[column] || null}
                            filters={filters}
                            onApply={onApplyFilter}
                            onClear={onClearFilter}
                            onClose={closeMenu}
                        />
                    )}
                </>
            )}
        </span>
    );
}