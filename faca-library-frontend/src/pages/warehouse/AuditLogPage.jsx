import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { History, RefreshCw, Filter, X, Plus, Pencil, Trash2, Save, RotateCcw } from 'lucide-react';
import useAuditLogs from '../../hooks/useAuditLogs';
import AuditLogTable from '../../components/audit/AuditLogTable';
import RestoreConfirmModal from '../../components/warehouse/RestoreConfirmModal';
import DeleteLogModal from '../../components/warehouse/DeleteLogModal';
import WarehousePagination from '../../components/warehouse/WarehousePagination';
import { ACTION_OPTIONS } from '../../components/audit/auditConfig';
import { isAdmin } from '../../services/authUtils';

const PAGE_LIMIT = 20;
const labelCls = 'mb-1.5 block truncate text-xs font-medium text-slate-500';
const inputCls =
    'h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 [color-scheme:light] transition-colors focus:border-[#C8102E] focus:outline-none focus:ring-1 focus:ring-[#C8102E]';

/**
 * AuditLogPage — trang Nhật ký & Lịch sử chỉnh sửa dữ liệu kho.
 * Cho phép lọc theo bảng / hành động / khoảng thời gian,
 * xem giá trị TRƯỚC & SAU của từng thay đổi.
 */
export default function AuditLogPage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [page, setPage] = useState(1);
    // Bộ lọc đang ÁP DỤNG (được đồng bộ lên URL để chia sẻ được)
    const [filters, setFilters] = useState({
        tableName: searchParams.get('tableName') || '',
        actionType: searchParams.get('actionType') || '',
        from: searchParams.get('from') || '',
        to: searchParams.get('to') || '',
    });
    // Modal khôi phục dữ liệu từ nhật ký (chỉ Admin)
    const [restoreTarget, setRestoreTarget] = useState(null);
    // Modal xóa bản ghi nhật ký (chỉ Admin) — { log } đang chọn
    const [deleteTarget, setDeleteTarget] = useState(null);
    const canRestore = isAdmin();

    const params = {
        page,
        limit: PAGE_LIMIT,
        tableName: filters.tableName,
        actionType: filters.actionType,
        from: filters.from,
        to: filters.to,
    };

    const { logs, pagination, summary, tables, isLoading, isFetching, isError, error, refetch } = useAuditLogs(params);

    /** Cập nhật bộ lọc + đồng bộ URL + về trang 1. */
    const applyFilters = (patch) => {
        const next = { ...filters, ...patch };
        setFilters(next);
        setPage(1);
        const qs = {};
        Object.entries(next).forEach(([k, v]) => { if (v) qs[k] = v; });
        setSearchParams(qs, { replace: true });
    };

    const resetFilters = () => {
        setFilters({ tableName: '', actionType: '', from: '', to: '' });
        setPage(1);
        setSearchParams({}, { replace: true });
    };

    const hasActiveFilters = Boolean(
        filters.tableName || filters.actionType || filters.from || filters.to,
    );

    // Thẻ thống kê — liệt kê TƯỜNG MINH để không bị trùng nhãn:
    //  - Backend ghi song song INSERT + CREATE cho cùng 1 lần thêm 1 dòng
    //    -> dùng max() thay vì cộng để không nhân đôi số thao tác.
    //  - Backend normalize BULK_SAVE -> BULK_UPDATE khi lưu, nhưng vẫn cộng dồn
    //    cả 2 cho chắc dữ liệu log cũ.
    //  - Không hiện thẻ "Nhập từ Excel" (log IMPORT là log khởi tạo từng dòng, trùng số liệu).
    const summaryCards = [
        { label: 'Tổng thao tác', value: summary?.total ?? 0, cls: 'bg-slate-100 text-slate-700', Icon: History },
        {
            label: 'Thêm mới',
            value: Math.max(summary?.byAction?.INSERT ?? 0, summary?.byAction?.CREATE ?? 0),
            cls: 'bg-emerald-100 text-emerald-700',
            Icon: Plus,
        },
        { label: 'Cập nhật', value: summary?.byAction?.UPDATE ?? 0, cls: 'bg-sky-100 text-sky-700', Icon: Pencil },
        { label: 'Xóa', value: summary?.byAction?.DELETE ?? 0, cls: 'bg-red-100 text-red-700', Icon: Trash2 },
        {
            label: 'Lưu hàng loạt',
            value: (summary?.byAction?.BULK_UPDATE ?? 0) + (summary?.byAction?.BULK_SAVE ?? 0),
            cls: 'bg-violet-100 text-violet-700',
            Icon: Save,
        },
        { label: 'Khôi phục', value: summary?.byAction?.RESTORE ?? 0, cls: 'bg-teal-100 text-teal-700', Icon: RotateCcw },
    ];

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            {/* ===== Tiêu đề ===== */}
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                        <History size={22} />
                    </span>
                    <div>
                        <h1 className="text-xl font-bold text-slate-800">Nhật ký & Lịch sử chỉnh sửa</h1>
                        <p className="mt-0.5 text-sm text-slate-500">
                            Ghi nhận ai đã sửa gì, lúc nào, và giá trị trước / sau của dữ liệu kho.
                        </p>
                    </div>
                </div>
                <button type="button" onClick={() => refetch()} disabled={isFetching}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50">
                    <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
                    Làm mới
                </button>
            </div>

            {/* ===== Thẻ thống kê theo hành động ===== */}
            <div className="mb-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {summaryCards.map(({ label, value, cls, Icon }) => (
                    <div key={label} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div>
                            <p className="text-xs font-medium text-slate-500">{label}</p>
                            <p className="mt-1 text-2xl font-extrabold text-slate-900">{value}</p>
                        </div>
                        <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${cls}`}>
                            <Icon size={18} />
                        </span>
                    </div>
                ))}
            </div>

            {/* ===== Bộ lọc ===== */}
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    setPage(1);
                    refetch();
                }}
                className="mb-5 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm"
            >
                <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
                        <Filter size={14} className="text-slate-600" />
                        <span>Bộ lọc</span>
                    </div>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#C8102E] cursor-pointer border-0 bg-transparent"
                        >
                            <X size={13} />
                            <span>Đặt lại</span>
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                    <div className="min-w-0">
                        <label className={labelCls} htmlFor="audit-table">Bảng dữ liệu</label>
                        <select
                            id="audit-table"
                            value={filters.tableName}
                            onChange={(e) => applyFilters({ tableName: e.target.value })}
                            className={inputCls}
                        >
                            <option value="">Tất cả bảng</option>
                            {tables.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                    </div>
                    <div className="min-w-0">
                        <label className={labelCls} htmlFor="audit-action">Hành động</label>
                        <select
                            id="audit-action"
                            value={filters.actionType}
                            onChange={(e) => applyFilters({ actionType: e.target.value })}
                            className={inputCls}
                        >
                            <option value="">Tất cả</option>
                            {ACTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                    </div>
                    <div className="min-w-0">
                        <label className={labelCls} htmlFor="audit-from">Từ ngày</label>
                        <input
                            id="audit-from"
                            type="date"
                            value={filters.from}
                            onChange={(e) => applyFilters({ from: e.target.value })}
                            className={inputCls}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        />
                    </div>
                    <div className="min-w-0">
                        <label className={labelCls} htmlFor="audit-to">Đến ngày</label>
                        <input
                            id="audit-to"
                            type="date"
                            value={filters.to}
                            onChange={(e) => applyFilters({ to: e.target.value })}
                            className={inputCls}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-1">
                        <button
                            type="submit"
                            disabled={isFetching}
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border-0 bg-[#C8102E] px-4 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#A60D26] disabled:opacity-60 lg:w-auto cursor-pointer"
                        >
                            <Filter size={14} />
                            <span>Lọc</span>
                        </button>
                    </div>
                </div>
            </form>

            {isError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-10 text-center text-sm text-red-600">
                    {error?.response?.data?.message || error?.message || 'Không tải được nhật ký.'}
                </div>
            ) : (
                <>
                    <AuditLogTable
                        logs={logs}
                        loading={isLoading}
                        canRestore={canRestore}
                        onRestore={(log, changeIndex) => setRestoreTarget({ log, changeIndex })}
                        onDelete={canRestore ? (log) => setDeleteTarget(log) : null}
                    />
                    <WarehousePagination
                        page={pagination.page}
                        totalPages={pagination.totalPages}
                        totalRows={pagination.total}
                        pageLimit={pagination.limit}
                        loading={isFetching}
                        onPageChange={setPage}
                    />
                </>
            )}

            {/* Modal xác nhận khôi phục dữ liệu từ nhật ký */}
            {restoreTarget && (
                <RestoreConfirmModal
                    log={restoreTarget.log}
                    changeIndex={restoreTarget.changeIndex ?? null}
                    onClose={() => setRestoreTarget(null)}
                    onRestored={() => {
                        setRestoreTarget(null);
                        refetch();
                    }}
                />
            )}

            {/* Modal xác nhận xóa bản ghi nhật ký (chỉ Admin) */}
            {deleteTarget && (
                <DeleteLogModal
                    log={deleteTarget}
                    onClose={() => setDeleteTarget(null)}
                    onDeleted={() => {
                        setDeleteTarget(null);
                        refetch();
                    }}
                />
            )}
        </div>
    );
}