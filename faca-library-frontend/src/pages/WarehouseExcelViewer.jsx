import { useMemo, useState, useCallback } from 'react';
import WarehouseToolbar from '../components/warehouse/WarehouseToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import AuditHistoryModal from '../components/warehouse/AuditHistoryModal';
import useSheetHeader from '../hooks/useSheetHeader';
import WarehouseRowsTable from '../components/warehouse/WarehouseRowsTable';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import { FALLBACK_SOURCES, makeColumnLabel } from '../components/warehouse/warehouseConfig';
import useWarehouseSources from '../hooks/useWarehouseSources';
import useWarehouseRows from '../hooks/useWarehouseRows';
import { PAGE_LIMIT } from '../services/warehouseService';

/**
 * WarehouseExcelViewer — trang "Kho & Vật tư" (/warehouse): CHỈ XEM (read-only) dữ liệu kho.
 *
 * Phần chỉnh sửa (Bảng nhập liệu, Thêm dòng / Thêm cột / Xoá dòng / Lưu dữ liệu / Xoá sheet /
 * Sheet mới) đã được tách sang trang riêng "Edit Warehouse" (/warehouse/edit) dành cho
 * Admin & Warehouse.
 *
 * Cấu trúc:
 *  - Hiển thị   : src/components/warehouse/* (toolbar, bảng chỉ xem, phân trang)
 *  - Nạp dữ liệu: src/hooks/useWarehouseSources.js, src/hooks/useWarehouseRows.js
 *  - Gọi API    : src/services/warehouseService.js
 *  - Cấu hình   : src/components/warehouse/warehouseConfig.js
 */
export default function WarehouseExcelViewer() {
    // ===== Danh mục sheet động từ backend (GET /warehouse/sources) =====
    const { sources, source, setSource } = useWarehouseSources({ fallbackSources: FALLBACK_SOURCES });

    // ===== Dữ liệu bảng xem (phân trang + tìm kiếm + sắp xếp phía Database) =====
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
    } = useWarehouseRows({ source });

    // ===== Khối thông tin Header / Metadata của sheet (tên file gốc, người nhập, tổng bản ghi...) =====
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    // Trạng thái thu gọn được nhớ lại giữa các lần mở trang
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
            {/* Header thông tin kho + ô Tìm kiếm + badge số bản ghi + Dropdown chọn Sheet.
                Không còn nút chỉnh sửa (Xoá sheet / Sheet mới) — đã tách sang Edit Warehouse. */}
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

            {/* Khối thông tin Header / Metadata của sheet (có thể thu gọn) */}
            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
            />

            {/* Bảng dữ liệu CHỈ XEM (Read-only Data Table) */}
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

            {/* Footer phân trang */}
            <WarehousePagination
                page={page}
                totalPages={totalPages}
                totalRows={totalRows}
                pageLimit={PAGE_LIMIT}
                loading={loading}
                onPageChange={setPage}
            />

            {/* Modal lịch sử chỉnh sửa của bản ghi */}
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
