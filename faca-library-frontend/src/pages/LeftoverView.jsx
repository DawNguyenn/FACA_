/**
 * LeftoverView — trang "Dữ liệu Leftover" (/leftover-view): CHỈ XEM (read-only) dữ liệu Leftover.
 * Clone trải nghiệm trang "Quản lý kho" (WarehouseExcelViewer) & LabView sang Leftover:
 *  - Dropdown chọn các sheet Leftover — dùng useLeftoverSources.
 *  - Bảng dữ liệu CHỈ XEM dùng chung WarehouseRowsTable (sort + filter từng cột,
 *    cột # STT, không có ô tick / nút xóa / thanh Thêm dòng / Lưu).
 *  - Khối metadata dùng chung SheetHeaderCard (accent emerald).
 *
 * Mọi role đăng nhập đều xem được (ProtectedRoute). Chỉnh sửa nằm ở
 * /leftover-management (WarehouseEditRoute — Admin & Warehouse).
 */
import { useMemo, useState, useCallback } from 'react';
import LeftoverToolbar from '../components/leftover/LeftoverToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import AuditHistoryModal from '../components/Audit/AuditHistoryModal';
import useSheetHeader from '../hooks/useSheetHeader';
import WarehouseRowsTable from '../components/warehouse/WarehouseRowsTable';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import useLeftoverSources from '../hooks/useLeftoverSources';
import useWarehouseRows from '../hooks/useWarehouseRows';
import { LEFTOVER_FALLBACK_SOURCES, leftoverColumnLabel } from '../components/leftover/leftoverConfig';
import { PAGE_LIMIT } from '../services/warehouseService';

export default function LeftoverView() {
    // ===== Danh mục các sheet Leftover từ backend (GET /warehouse/sources, lọc "leftover_") =====
    const { sources, source, setSource } = useLeftoverSources();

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

    // ===== Khối thông tin Header / Metadata của sheet Leftover =====
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError } = useSheetHeader(source);
    const [headerCollapsed, setHeaderCollapsed] = useState(
        () => localStorage.getItem('leftover_sheet_header_collapsed') === '1',
    );
    const toggleHeaderCollapsed = useCallback(() => {
        setHeaderCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('leftover_sheet_header_collapsed', next ? '1' : '0');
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

    const activeSource = sources.find((s) => s.key === source) || sources[0] || LEFTOVER_FALLBACK_SOURCES[0];

    // Mở lịch sử chỉnh sửa cho 1 bản ghi của sheet Leftover hiện tại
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
            {/* Header "Dữ liệu Leftover" + tìm kiếm + badge bản ghi + dropdown sheet + badge chỉ đọc */}
            <LeftoverToolbar
                title="Dữ liệu Leftover"
                subtitle="Dữ liệu Leftover"
                accent="emerald"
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

            {/* Khối thông tin Header / Metadata của sheet Leftover (thu gọn được, accent emerald) */}
            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                accent="emerald"
            />

            {/* Bảng dữ liệu CHỈ XEM (không tick chọn / xóa dòng / thêm dòng / lưu) */}
            <WarehouseRowsTable
                allColumns={allColumns}
                labelFor={leftoverColumnLabel}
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

            {/* Modal lịch sử chỉnh sửa của bản ghi */}
            {historyTarget && (
                <AuditHistoryModal
                    tableName={historyTarget.table}
                    recordId={historyTarget.id}
                    onClose={() => setHistoryTarget(null)}
                />
            )}

            {/* Footer phân trang */}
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