import { useCallback, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import SheetHeaderCard from './SheetHeaderCard';
import WarehouseRowsTable from './WarehouseRowsTable';
import WarehousePagination from './WarehousePagination';
import AuditHistoryModal from '../Audit/AuditHistoryModal';
import useSheetHeader from '../../hooks/useSheetHeader';
import useSheetHeaderCollapse from '../../hooks/useSheetHeaderCollapse';
import useWarehouseRows from '../../hooks/useWarehouseRows';
import useWindowRefresh from '../../hooks/useWindowRefresh';
import { useToast } from '../../hooks/useToast';
import { fetchWarehouseRows, PAGE_LIMIT } from '../../services/warehouseService';
import { exportToExcel } from '../../utils/exportToExcel';

/**
 * StagingViewerLayout — shared read-only viewer layout for Warehouse, Lab, and Leftover sheets.
 * Preserves exact UI, props, and behavior of WarehouseExcelViewer / LabView / LeftoverView.
 */
export default function StagingViewerLayout({
    sources,
    source,
    setSource,
    fallbackSource,
    storageCollapseKey,
    headerAccent,
    refreshEvents = [],
    enableWindowRefresh = false,
    compactColumns = null,
    maxCompactColumns = 8,
    renderToolbar,
    getLabelFor,
}) {
    const {
        tableData,
        columns,
        customColumns,
        loading,
        error,
        page,
        setPage,
        totalPages,
        totalRows,
        search,
        setSearch,
        sort,
        handleSort,
        filters,
        setColumnFilter,
        clearColumnFilter,
        refresh,
    } = useWarehouseRows({ source });

    useWindowRefresh(enableWindowRefresh ? refresh : null, refreshEvents);

    const toast = useToast();
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    const [headerCollapsed, toggleHeaderCollapsed] = useSheetHeaderCollapse(storageCollapseKey);
    const [historyTarget, setHistoryTarget] = useState(null);
    const [exporting, setExporting] = useState(false);

    const allColumns = useMemo(
        () => [...columns, ...customColumns.map((c) => c.ColumnName)],
        [columns, customColumns],
    );

    // Chọn danh sách cột cơ bản để hiển thị gọn trên bảng chính (Xuất Excel & Drawer vẫn dùng allColumns đủ 100%)
    const visibleColumns = useMemo(() => {
        const usable = allColumns.filter((c) => String(c).toLowerCase() !== 'stagingid');
        if (!Array.isArray(compactColumns) || compactColumns.length === 0) {
            return usable.slice(0, maxCompactColumns);
        }
        const lowerMap = new Map(usable.map((c) => [String(c).toLowerCase(), c]));
        const matched = [];
        for (const key of compactColumns) {
            const real = lowerMap.get(String(key).toLowerCase());
            if (real && !matched.includes(real)) {
                matched.push(real);
                if (matched.length >= maxCompactColumns) break;
            }
        }
        if (matched.length >= 4) return matched;
        // Fallback an toàn cho các sheet tùy chỉnh có tên cột khác chuẩn
        const fallback = [...matched];
        for (const col of usable) {
            if (!fallback.includes(col)) {
                fallback.push(col);
                if (fallback.length >= maxCompactColumns) break;
            }
        }
        return fallback;
    }, [allColumns, compactColumns, maxCompactColumns]);

    const labelFor = useMemo(
        () => getLabelFor(customColumns),
        [getLabelFor, customColumns],
    );

    const activeSource = useMemo(
        () =>
            sources.find((s) => s.key === source) ||
            sources[0] ||
            fallbackSource || { key: '', label: '', table: '' },
        [sources, source, fallbackSource],
    );

    const openHistory = useCallback((row) => {
        if (!row || row.StagingID == null) return;
        setHistoryTarget({
            table: String(activeSource.table || '').replace(/^dbo\./i, ''),
            id: row.StagingID,
        });
    }, [activeSource]);

    const handleExportExcel = useCallback(async () => {
        if (exporting || !source) return;
        setExporting(true);
        try {
            const res = await fetchWarehouseRows(source, {
                search,
                sortBy: sort.by,
                sortDir: sort.dir,
                filters,
                all: true,
            });
            const exportRows = Array.isArray(res?.data) ? res.data : tableData;
            if (!exportRows.length) {
                toast.warning('Không có dữ liệu phù hợp bộ lọc hiện tại để xuất Excel.');
                return;
            }
            const exportCols = allColumns
                .filter((c) => c !== 'StagingID')
                .map((c) => ({ key: c, label: labelFor(c) || c }));
            const prefix = activeSource?.label || source || 'Du_Lieu';
            const { fileName, count } = await exportToExcel({
                filenamePrefix: prefix,
                sheetName: prefix,
                columns: exportCols,
                rows: exportRows,
            });
            toast.success(`Đã xuất ${count.toLocaleString('en-US')} dòng ra file ${fileName}`);
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Không thể xuất file Excel.');
        } finally {
            setExporting(false);
        }
    }, [activeSource, allColumns, exporting, filters, labelFor, search, sort.by, sort.dir, source, tableData, toast]);

    const rowOffset = (page - 1) * PAGE_LIMIT;

    return (
        <div className="mx-auto w-full max-w-[1320px] px-6 py-6">
            {renderToolbar({
                activeSource,
                loading,
                search,
                onSearchChange: setSearch,
                totalRows,
                sources,
                source,
                onSelectSource: setSource,
            })}

            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                {allColumns.length > visibleColumns.length ? (
                    <span className="text-xs text-slate-500" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        Hiển thị <strong className="text-slate-700">{visibleColumns.length}</strong> / {allColumns.length} cột cơ bản · Bấm vào dòng hoặc nút <strong>Chi tiết</strong> để xem đầy đủ
                    </span>
                ) : (
                    <span />
                )}
                <button
                    type="button"
                    disabled={exporting || loading || totalRows === 0}
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    {exporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                    )}
                    <span>{exporting ? 'Đang xuất Excel...' : 'Xuất Excel'}</span>
                </button>
            </div>

            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                accent={headerAccent}
            />

            <WarehouseRowsTable
                allColumns={allColumns}
                visibleColumns={visibleColumns}
                labelFor={labelFor}
                rows={tableData}
                loading={loading}
                error={error}
                activeSource={activeSource}
                rowOffset={rowOffset}
                canEdit={false}
                sortBy={sort.by}
                sortDir={sort.dir}
                onSort={handleSort}
                enableHeaderSort={false}
                onShowHistory={openHistory}
                sourceKey={source}
                filters={filters}
                onApplyFilter={(col, values) => {
                    if (values === null) clearColumnFilter(col);
                    else setColumnFilter(col, values);
                }}
                onClearFilter={clearColumnFilter}
            />

            <WarehousePagination
                page={page}
                totalPages={totalPages}
                totalRows={totalRows}
                pageLimit={PAGE_LIMIT}
                loading={loading}
                onPageChange={setPage}
            />

            {historyTarget && (
                <AuditHistoryModal
                    tableName={historyTarget.table}
                    recordId={historyTarget.id}
                    onClose={() => setHistoryTarget(null)}
                />
            )}
        </div>
    );
}
