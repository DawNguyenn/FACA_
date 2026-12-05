import { AlertTriangle, Check, Lock, Package, Plus, Search, Trash2 } from 'lucide-react';
import SourcePicker from '../warehouse/SourcePicker';

// Bảng màu nhấn theo module: emerald (Leftover mặc định) | rose (Lab).
// (Tailwind JIT cần chuỗi class đầy đủ nên dùng map tĩnh, không nối chuỗi.)
const ACCENT_STYLES = {
    rose: {
        card: 'border-rose-200',
        iconBox: 'bg-rose-100 text-rose-600',
        search: 'focus:border-rose-400 focus:ring-rose-100',
        primaryBtn: 'bg-rose-600 hover:bg-rose-700',
    },
    emerald: {
        card: 'border-emerald-200',
        iconBox: 'bg-emerald-100 text-emerald-600',
        search: 'focus:border-emerald-400 focus:ring-emerald-100',
        primaryBtn: 'bg-emerald-600 hover:bg-emerald-700',
    },
};

/**
 * LeftoverToolbar — thanh công cụ trang Leftover: tên sheet/bảng, ô tìm kiếm,
 * tổng số bản ghi, dropdown chọn sheet, nút Xóa/Tạo sheet (Admin & Warehouse)
 * và thông báo thao tác.
 * (Tái sử dụng SourcePicker của Warehouse cho dropdown chọn sheet;
 *  UX/UI giữ nguyên WarehouseToolbar/LabToolbar: tìm kiếm + badge số bản ghi +
 *  dropdown + nút Xoá/Tạo.)
 * Trang xem (/leftover-view) truyền canEdit=false;
 * trang sửa (/leftover-management) truyền canEdit=true.
 *
 * @param {{
 *   title?: string,
 *   subtitle?: string,            // mô tả 1 dòng dưới tiêu đề (mặc định: "Quản lý Leftover")
 *   accent?: 'rose'|'emerald',    // màu nhấn (Leftover=emerald, Lab=rose)
 *   Icon?: any,                   // icon đại diện (Leftover=Package, Lab=FlaskConical)
 *   showSheetActions?: boolean,   // bật/tắt nút Xoá/Sheet mới (mặc định: true)
 *   activeSource: {label: string, table: string},
 *   loading: boolean, canEdit: boolean,
 *   search: string, onSearchChange: (v: string) => void, totalRows: number,
 *   sources: Array, source: string, onSelectSource: (key: string) => void,
 *   onOpenDeleteSource?: () => void, onOpenAddSource?: () => void,
 *   actionMsg: {ok: boolean, msg: string} | null
 * }} props
 */
export default function LeftoverToolbar({
    title = 'Quản lý Leftover',
    subtitle = 'Quản lý Leftover',
    accent = 'emerald',
    Icon = Package,
    showSheetActions = true,
    activeSource,
    loading,
    canEdit,
    search,
    onSearchChange,
    totalRows,
    sources,
    source,
    onSelectSource,
    onOpenDeleteSource,
    onOpenAddSource,
    actionMsg,
}) {
    const tone = ACCENT_STYLES[accent] || ACCENT_STYLES.emerald;
    const showSheetBtns = canEdit && showSheetActions;

    return (
        <div className={`mb-6 rounded-2xl border ${tone.card} bg-white p-6 shadow-sm`}>
            <div className="flex items-start gap-3">
                <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone.iconBox}`}>
                    <Icon className="h-6 w-6" />
                </span>
                <div>
                    <h2 className="text-xl font-bold text-slate-800">{title}</h2>
                    <p className="mt-0.5 text-sm text-slate-500">
                        {subtitle} đọc trực tiếp từ SQL Server (bảng{' '}
                        <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">{activeSource.table}</code>)
                    </p>
                </div>
            </div>

            {/* Tìm kiếm + tổng số bản ghi + chọn sheet */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Tìm kiếm ..."
                        className={`w-72 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-700 shadow-sm transition placeholder:text-slate-400 focus:outline-none focus:ring-2 ${tone.search}`}
                    />
                </div>
                <span className="mr-auto rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    {totalRows} bản ghi
                </span>
                <div className="flex flex-wrap items-center gap-2">
                    {/* Dropdown chọn sheet */}
                    <SourcePicker
                        sources={sources}
                        source={source}
                        onSelect={onSelectSource}
                        disabled={loading}
                    />
                    {showSheetBtns ? (
                        <>
                            <button
                                onClick={onOpenDeleteSource}
                                disabled={loading}
                                className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                                title="Mở trang quản lý / xoá sheet Leftover (tránh xoá nhầm)"
                            >
                                <Trash2 className="h-3.5 w-3.5" /> Xoá sheet
                            </button>
                            <button
                                onClick={onOpenAddSource}
                                disabled={loading}
                                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${tone.primaryBtn}`}
                                title="Tạo sheet Leftover mới (tự tạo bảng SQL, không cần sửa code)"
                            >
                                <Plus className="h-3.5 w-3.5" /> Sheet mới
                            </button>
                        </>
                    ) : (
                        <span className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
                            <Lock className="h-3.5 w-3.5" /> Chế độ xem (chỉ đọc)
                        </span>
                    )}
                </div>
            </div>

            {/* Thông báo trạng thái thao tác */}
            {actionMsg && (
                <div
                    className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        actionMsg.ok
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                            : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                >
                    {actionMsg.ok ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    {actionMsg.msg}
                </div>
            )}
        </div>
    );
}