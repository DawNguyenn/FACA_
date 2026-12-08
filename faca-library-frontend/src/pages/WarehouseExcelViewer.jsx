import { useMemo, useState, useCallback, useEffect } from 'react';
import WarehouseToolbar from '../components/warehouse/WarehouseToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import AuditHistoryModal from '../components/Audit/AuditHistoryModal';
import useSheetHeader from '../hooks/useSheetHeader';
import WarehouseRowsTable from '../components/warehouse/WarehouseRowsTable';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import { FALLBACK_SOURCES, makeColumnLabel } from '../components/warehouse/warehouseConfig';
import useWarehouseSources from '../hooks/useWarehouseSources';
import useWarehouseRows from '../hooks/useWarehouseRows';
import { PAGE_LIMIT } from '../services/warehouseService';

export default function WarehouseExcelViewer() {
    // ===== Danh mục sheet động từ backend (GET /warehouse/sources) =====
    const { sources, source, setSource } = useWarehouseSources({ fallbackSources: FALLBACK_SOURCES });

    // ===== Dữ liệu bảng xem (phân trang + tìm kiếm + sắp xếp phía Database) =====
    const warehouseRowsState = useWarehouseRows({ source });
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
    } = warehouseRowsState;

    const triggerRefresh = useCallback(() => {
        if (typeof warehouseRowsState.refetch === 'function') {
            warehouseRowsState.refetch();
        } else if (typeof warehouseRowsState.reload === 'function') {
            warehouseRowsState.reload();
        } else if (typeof warehouseRowsState.fetchRows === 'function') {
            warehouseRowsState.fetchRows();
        }
    }, [warehouseRowsState]);

    useEffect(() => {
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                triggerRefresh();
            }
        };
        window.addEventListener('focus', triggerRefresh);
        window.addEventListener('warehouse:updated', triggerRefresh);
        window.addEventListener('lab:updated', triggerRefresh);
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            window.removeEventListener('focus', triggerRefresh);
            window.removeEventListener('warehouse:updated', triggerRefresh);
            window.removeEventListener('lab:updated', triggerRefresh);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [triggerRefresh]);

    // ===== Khối thông tin Header / Metadata của sheet (tên file gốc, người nhập, tổng bản ghi...) =====
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    const [headerCollapsed, setHeaderCollapsed] = useState(
        () => localStorage.getItem('warehouse_sheet_header_collapsed') === '1'
    );
    const toggleHeaderCollapsed = useCallback(() => {
        setHeaderCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('warehouse_sheet_header_collapsed', next ? '1' : '0');
            return next;
        });
    }, []);

    // Lịch sử chỉnh sửa của 1 bản ghi: { table, id }
    const [historyTarget, setHistoryTarget] = useState(null);

    // Toàn bộ cột hiển thị = cột gốc + cột tùy chỉnh
    const allColumns = useMemo(
        () => [...columns, ...customColumns.map((c) => c.ColumnName)],
        [columns, customColumns],
    );
    // Nhãn cột có xét metadata cột mở rộng
    const labelFor = useMemo(() => makeColumnLabel(customColumns), [customColumns]);

    const activeSource = sources.find((s) => s.key === source) || sources[0] || FALLBACK_SOURCES[0];

    // Mở lịch sử chỉnh sửa cho 1 bản ghi của sheet hiện tại
    const openHistory = useCallback((row) => {
        if (!row || row.StagingID == null) return;
        setHistoryTarget({
            table: String(activeSource.table || '').replace(/^dbo\./i, ''),
            id: row.StagingID,
        });
    }, [activeSource]);

    const rowOffset = (page - 1) * PAGE_LIMIT;

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            <WarehouseToolbar
                activeSource={activeSource}
                loading={loading}
                canEdit={false}
                search={search}
                onSearchChange={setSearch}
                totalRows={totalRows}
                sources={sources}
                source={source}
                onSelectSource={setSource}
                actionMsg={null}
            />

            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
            />

            <WarehouseRowsTable
                allColumns={allColumns}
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
                onShowHistory={openHistory}
                sourceKey={source}
                filters={filters}
                onApplyFilter={(col, values) => { if (values === null) clearColumnFilter(col); else setColumnFilter(col, values); }}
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