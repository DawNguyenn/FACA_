import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package } from 'lucide-react';
import WarehouseDataGrid from '../components/warehouse/WarehouseDataGrid';
import LabToolbar from '../components/lab/LabToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import SheetMetaModal from '../components/warehouse/SheetMetaModal';
import useSheetHeader from '../hooks/useSheetHeader';
import useLeftoverSources from '../hooks/useLeftoverSources';
import { LEFTOVER_FALLBACK_SOURCES, leftoverColumnLabel } from '../components/leftover/leftoverConfig';
import { canEditWarehouse } from '../services/authUtils';

/**
 * LeftoverManagement — trang "Chỉnh sửa Leftover Y26-Y27" (/leftover-management):
 * bảng nhập liệu trực tiếp (Excel-like) cho sheet Leftover, tái sử dụng TRIỆT ĐỂ
 * component & API của Warehouse/Lab:
 *  - Dropdown chọn sheet Leftover (tiền tố "leftover") — dùng useLeftoverSources.
 *  - Bảng dữ liệu dùng CHUNG WarehouseDataGrid (source-agnostic): gọi
 *    /warehouse/:source (list, bulk-save, CRUD dòng/cột, distinct) -> Thêm dòng /
 *    Thêm cột / Xoá dòng / Lưu / Sắp xếp / Lọc hoạt động y hệt Edit Warehouse.
 *  - Leftover KHÔNG có nút tạo/xoá sheet (showSheetActions=false) — chỉ nhập liệu.
 *
 * Quyền sửa: chỉ Admin & Warehouse (canEditWarehouse) — các role khác chỉ xem.
 */
export default function LeftoverManagement() {
    const navigate = useNavigate();
    const canEdit = canEditWarehouse();

    const [search, setSearch] = useState('');
    const [stats, setStats] = useState({ loaded: 0, visible: 0, columns: 0, loading: false });

    // Sheet Leftover từ backend (lọc SourceKey "leftover"), fallback danh sách cứng.
    const { sources, source, setSource } = useLeftoverSources();
    const activeSource = sources.find((s) => s.key === source) || sources[0] || LEFTOVER_FALLBACK_SOURCES[0];

    // ===== Khối thông tin Header / Metadata của sheet Leftover =====
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError, reload: reloadSheetHeader } = useSheetHeader(source);
    const [headerCollapsed, setHeaderCollapsed] = useState(
        () => localStorage.getItem('leftover_sheet_header_collapsed') === '1'
    );
    const [showMeta, setShowMeta] = useState(false);
    const toggleHeaderCollapsed = useCallback(() => {
        setHeaderCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('leftover_sheet_header_collapsed', next ? '1' : '0');
            return next;
        });
    }, []);

    const handleStatsChange = useCallback((s) => setStats(s), []);

    // Đổi sheet Leftover: xoá từ khóa tìm kiếm để không lọc nhầm sang sheet mới
    const handleSelectSource = (key) => {
        setSearch('');
        setSource(key);
    };

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            {/* Thanh công cụ: tìm kiếm + chọn sheet Leftover + thông tin trạng thái bảng */}
            <LabToolbar
                title="Chỉnh sửa Leftover"
                subtitle="Dữ liệu Leftover"
                accent="emerald"
                Icon={Package}
                showSheetActions={false}
                activeSource={activeSource}
                loading={stats.loading}
                canEdit={canEdit}
                search={search}
                onSearchChange={setSearch}
                totalRows={search.trim() ? stats.visible : stats.loaded}
                sources={sources}
                source={source}
                onSelectSource={handleSelectSource}
                actionMsg={null}
            />

            {/* Khối thông tin Header / Metadata của sheet Leftover (thu gọn được, accent emerald) */}
            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                canEdit={canEdit}
                onEdit={() => setShowMeta(true)}
                accent="emerald"
            />

            {/* Bảng nhập liệu Leftover — dùng chung WarehouseDataGrid (thêm/sửa/xoá dòng, lưu) */}
            <WarehouseDataGrid
                key={activeSource.key}
                source={activeSource.key}
                sourceInfo={{ label: activeSource.label, table: activeSource.table }}
                canEdit={canEdit}
                labelFor={leftoverColumnLabel}
                search={search}
                onStatsChange={handleStatsChange}
            />

            {/* Modal sửa metadata header của sheet Leftover (chỉ Admin & Warehouse) */}
            {showMeta && (
                <SheetMetaModal
                    source={activeSource.key}
                    header={sheetHeader}
                    onClose={() => setShowMeta(false)}
                    onSaved={() => reloadSheetHeader()}
                />
            )}

            <div className="mt-4">
                <button
                    type="button"
                    onClick={() => navigate('/leftover-view')}
                    className="text-sm font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                >
                    ← Về Leftover
                </button>
            </div>
        </div>
    );
}