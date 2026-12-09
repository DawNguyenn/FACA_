import { useCallback, useMemo, useState } from 'react';
import SheetHeaderCard from './SheetHeaderCard';
import WarehouseRowsTable from './WarehouseRowsTable';
import WarehousePagination from './WarehousePagination';
import AuditHistoryModal from '../Audit/AuditHistoryModal';
import useSheetHeader from '../../hooks/useSheetHeader';
import useSheetHeaderCollapse from '../../hooks/useSheetHeaderCollapse';
import useWarehouseRows from '../../hooks/useWarehouseRows';
import useWindowRefresh from '../../hooks/useWindowRefresh';
import { PAGE_LIMIT } from '../../services/warehouseService';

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

    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    const [headerCollapsed, toggleHeaderCollapsed] = useSheetHeaderCollapse(storageCollapseKey);
    const [historyTarget, setHistoryTarget] = useState(null);

    const allColumns = useMemo(
        () => [...columns, ...customColumns.map((c) => c.ColumnName)],
        [columns, customColumns],
    );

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

    const rowOffset = (page - 1) * PAGE_LIMIT;

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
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
