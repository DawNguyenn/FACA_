/**
 * LabView — trang "Dữ liệu Lab" (/lab-view): CHỈ XEM (read-only) dữ liệu Lab.
 * Clone trải nghiệm trang "Quản lý kho" (WarehouseExcelViewer) sang Lab:
 *  - Dropdown chọn 13 sheet Lab (CHS Y26 ... PDX thừa) — dùng useLabSources
 *    (đã sanitize nhãn "PDX thừa" dù backend còn mojibake).
 *  - Bảng dữ liệu CHỈ XEM dùng chung WarehouseRowsTable (sort + filter từng cột,
 *    cột # STT, không có ô tick / nút xóa / thanh Thêm dòng / Lưu).
 *  - Khối metadata dùng chung SheetHeaderCard (accent rose).
 *
 * Mọi role đăng nhập đều xem được (ProtectedRoute). Chỉnh sửa nằm ở
 * /lab-management (WarehouseEditRoute — Admin & Warehouse).
 */
import { useMemo, useState, useCallback } from 'react';
import LabToolbar from '../components/lab/LabToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import AuditHistoryModal from '../components/warehouse/AuditHistoryModal';
import useSheetHeader from '../hooks/useSheetHeader';
import WarehouseRowsTable from '../components/warehouse/WarehouseRowsTable';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import useLabSources from '../hooks/useLabSources';
import useWarehouseRows from '../hooks/useWarehouseRows';
import { LAB_FALLBACK_SOURCES, labColumnLabel } from '../components/lab/labConfig';
import { PAGE_LIMIT } from '../services/warehouseService';

export default function LabView() {
    // ===== Danh mục 13 sheet Lab từ backend (GET /warehouse/sources, lọc "lab_") =====
    const { sources, source, setSource } = useLabSources();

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

    // ===== Khối thông tin Header / Metadata của sheet Lab =====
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

    // Lịch sử chỉnh sửa của 1 bản ghi: { table, id }
    const [historyTarget, setHistoryTarget] = useState(null);

    // Toàn bộ cột hiển thị = cột gốc + cột tùy chỉnh
    const allColumns = useMemo(
        () => [...columns, ...customColumns.map((c) => c.ColumnName)],
        [columns, customColumns],
    );

    const activeSource = sources.find((s) => s.key === source) || sources[0] || LAB_FALLBACK_SOURCES[0];

    // Mở lịch sử chỉnh sửa cho 1 bản ghi của sheet Lab hiện tại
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
            {/* Header "Quản lý Lab" + tìm kiếm + badge bản ghi + dropdown sheet + badge chỉ đọc */}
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

            {/* Khối thông tin Header / Metadata của sheet Lab (thu gọn được, accent rose) */}
            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                accent="rose"
            />

            {/* Bảng dữ liệu CHỈ XEM (không tick chọn / xóa dòng / thêm dòng / lưu) */}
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
