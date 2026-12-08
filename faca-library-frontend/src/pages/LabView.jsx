import { useMemo, useState, useCallback, useEffect } from 'react';
import LabToolbar from '../components/lab/LabToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import AuditHistoryModal from '../components/Audit/AuditHistoryModal';
import useSheetHeader from '../hooks/useSheetHeader';
import WarehouseRowsTable from '../components/warehouse/WarehouseRowsTable';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import useLabSources from '../hooks/useLabSources';
import useWarehouseRows from '../hooks/useWarehouseRows';
import { LAB_FALLBACK_SOURCES, labColumnLabel } from '../components/lab/labConfig';
import { PAGE_LIMIT } from '../services/warehouseService';

export default function LabView() {
    const { sources, source, setSource } = useLabSources();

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
        window.addEventListener('lab:updated', triggerRefresh);
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            window.removeEventListener('focus', triggerRefresh);
            window.removeEventListener('lab:updated', triggerRefresh);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [triggerRefresh]);

    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    const [headerCollapsed, setHeaderCollapsed] = useState(
        () => localStorage.getItem('lab_sheet_header_collapsed') === '1',
    );
    const toggleHeaderCollapsed = useCallback(() => {
        setHeaderCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('lab_sheet_header_collapsed', next ? '1' : '0');
            return next;
        });
    }, []);

    const [historyTarget, setHistoryTarget] = useState(null);

    const allColumns = useMemo(
        () => [...columns, ...customColumns.map((c) => c.ColumnName)],
        [columns, customColumns],
    );

    const activeSource = sources.find((s) => s.key === source) || sources[0] || LAB_FALLBACK_SOURCES[0];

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
            <LabToolbar
                title="Quản lý Lab"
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
                accent="rose"
            />

            <WarehouseRowsTable
                allColumns={allColumns}
                labelFor={labColumnLabel}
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

            {historyTarget && (
                <AuditHistoryModal
                    tableName={historyTarget.table}
                    recordId={historyTarget.id}
                    onClose={() => setHistoryTarget(null)}
                />
            )}

            <WarehousePagination
                page={page}
                totalPages={totalPages}
                totalRows={totalRows}
                pageLimit={PAGE_LIMIT}
                loading={loading}
                onPageChange={setPage}
            />
        </div>
    );
}