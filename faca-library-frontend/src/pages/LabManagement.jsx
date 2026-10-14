import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import WarehouseDataGrid from '../components/warehouse/WarehouseDataGrid';
import LabToolbar from '../components/lab/LabToolbar';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import SheetMetaModal from '../components/warehouse/SheetMetaModal';
import NewSheetModal from '../components/warehouse/NewSheetModal';
import DeleteSheetModal from '../components/warehouse/DeleteSheetModal';
import useSheetHeader from '../hooks/useSheetHeader';
import useLabSources from '../hooks/useLabSources';
import {
    LAB_FALLBACK_SOURCES,
    LAB_FALLBACK_TEMPLATES_MAP,
    labColumnLabel,
    normalizeLabKey,
} from '../components/lab/labConfig';
import { canEditWarehouse } from '../services/authUtils';
import {
    createWarehouseSource,
    deleteWarehouseSource,
} from '../services/warehouseService';

/**
 * LabManagement — trang "Chỉnh sửa dữ liệu Lab" (/lab-management): bảng nhập liệu trực tiếp
 * (Excel-like) cho 13 sheet Lab, tái sử dụng TRIỆT ĐỂ component & API của Warehouse.
 *
 *  - Dropdown chọn 13 sheet Lab (CHS Y26 ... PDX thừa) — dùng useLabSources.
 *  - Bảng dữ liệu dùng CHUNG WarehouseDataGrid (component source-agnostic):
 *    nó gọi /warehouse/:source (list, bulk-save, CRUD dòng/cột, distinct) — mà các
 *    sheet Lab đã đăng ký trong dbo.Staging_Sources (migration create_lab_tables.sql)
 *    nên toàn bộ thao tác Thêm dòng / Thêm cột / Xoá dòng / Lưu / Sắp xếp / Lọc
 *    hoạt động y hệt trang Edit Warehouse.
 *  - Nhãn 18 cột Lab đổi sang labColumnLabel (bảng từ điển riêng của Lab).
 *  - Quản lý sheet (Tạo/Xoá) + Header/Metadata: tái sử dụng modal & thẻ của Warehouse.
 *
 * Quyền sửa: chỉ Admin & Warehouse (canEditWarehouse) — các role khác chỉ xem.
 */
export default function LabManagement() {
    const navigate = useNavigate();
    const canEdit = canEditWarehouse();

    const [search, setSearch] = useState('');
    const [actionMsg, setActionMsg] = useState(null);
    const [busy, setBusy] = useState(false);
    const [stats, setStats] = useState({ loaded: 0, visible: 0, columns: 0, loading: false });

    // ===== Modal: tạo sheet Lab mới =====
    const [showAddSource, setShowAddSource] = useState(false);
    const [newSource, setNewSource] = useState({ key: '', label: '', templateKey: 'lab' });
    // ===== Modal: quản lý / xoá sheet Lab (có xác nhận để tránh xoá nhầm) =====
    const [showDeleteSource, setShowDeleteSource] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [confirmName, setConfirmName] = useState('');
    const [deleting, setDeleting] = useState(false);

    // 13 sheet Lab từ backend (lọc SourceKey "lab_"), fallback danh sách cứng.
    const { sources, templates, source, setSource, reloadSources } = useLabSources();
    const activeSource = sources.find((s) => s.key === source) || sources[0] || LAB_FALLBACK_SOURCES[0];

    // ===== Khối thông tin Header / Metadata của sheet Lab (dùng chung API sheet meta) =====
    const { header: sheetHeader, loading: sheetHeaderLoading, error: sheetHeaderError, reload: reloadSheetHeader } = useSheetHeader(source);
    const [headerCollapsed, setHeaderCollapsed] = useState(
        () => localStorage.getItem('lab_sheet_header_collapsed') === '1'
    );
    const [showMeta, setShowMeta] = useState(false);
    const toggleHeaderCollapsed = useCallback(() => {
        setHeaderCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem('lab_sheet_header_collapsed', next ? '1' : '0');
            return next;
        });
    }, []);

    const notify = (msg, ok = true) => {
        setActionMsg({ ok, msg });
        setTimeout(() => setActionMsg(null), 4000);
    };

    const handleStatsChange = useCallback((s) => setStats(s), []);

    // Đổi sheet Lab: xoá từ khóa tìm kiếm để không lọc nhầm sang sheet mới
    const handleSelectSource = (key) => {
        setSearch('');
        setSource(key);
    };

    // ===== Tạo sheet Lab mới (tự tạo bảng SQL theo template lab 18 cột) =====
    const submitNewSource = async () => {
        const key = normalizeLabKey(newSource.key);
        if (!key || !newSource.label.trim()) {
            notify('Nhập key + tên hiển thị (vd key=lab_qc_y27, tên=QC Y27).', false);
            return;
        }
        setBusy(true);
        try {
            const res = await createWarehouseSource({
                key,
                label: newSource.label.trim(),
                templateKey: newSource.templateKey,
            });
            if (res.success) {
                notify(res.message || 'Đã tạo sheet Lab mới.');
                setShowAddSource(false);
                setNewSource({ key: '', label: '', templateKey: 'lab' });
                // Tự đồng bộ danh mục sheet + chọn sheet mới vừa tạo
                const createdKey = res.source && res.source.key;
                await reloadSources(createdKey || undefined);
            } else notify(res.message || 'Tạo sheet Lab thất bại.', false);
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally { setBusy(false); }
    };

    // ===== Xoá sheet Lab (chỉ Admin & Warehouse, phải gõ đúng tên để xác nhận) =====
    const submitDeleteSource = async () => {
        if (!deleteTarget) return;
        if (confirmName.trim() !== String(deleteTarget.label).trim()) {
            notify('Tên xác nhận không khớp. Hãy gõ đúng tên hiển thị của sheet.', false);
            return;
        }
        setDeleting(true);
        try {
            const res = await deleteWarehouseSource(deleteTarget.key);
            if (res.success) {
                notify(res.message || 'Đã xoá sheet Lab.');
                setShowDeleteSource(false);
                setDeleteTarget(null);
                setConfirmName('');
                setSearch('');
                await reloadSources();
            } else {
                notify(res.message || 'Xoá sheet Lab thất bại.', false);
            }
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally {
            setDeleting(false);
        }
    };

    // Templates cho modal tạo sheet: ưu tiên backend, fallback map 18 cột Lab
    const newSheetTemplates = Object.keys(templates).length ? templates : LAB_FALLBACK_TEMPLATES_MAP;

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            {/* Thanh công cụ: tìm kiếm + chọn sheet Lab + thông tin trạng thái bảng */}
            <LabToolbar
                title="Chỉnh sửa dữ liệu Lab"
                activeSource={activeSource}
                loading={busy || stats.loading}
                canEdit={canEdit}
                search={search}
                onSearchChange={setSearch}
                totalRows={search.trim() ? stats.visible : stats.loaded}
                sources={sources}
                source={source}
                onSelectSource={handleSelectSource}
                onOpenDeleteSource={() => setShowDeleteSource(true)}
                onOpenAddSource={() => setShowAddSource(true)}
                actionMsg={actionMsg}
            />

            {/* Khối thông tin Header / Metadata của sheet Lab (thu gọn được, accent rose) */}
            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                canEdit={canEdit}
                onEdit={() => setShowMeta(true)}
                accent="rose"
            />

            {/* Bảng nhập liệu Lab — dùng chung WarehouseDataGrid (18 cột Lab) */}
            <WarehouseDataGrid
                key={activeSource.key}
                source={activeSource.key}
                sourceInfo={{ label: activeSource.label, table: activeSource.table }}
                canEdit={canEdit}
                labelFor={labColumnLabel}
                search={search}
                onStatsChange={handleStatsChange}
            />

            {/* Modal tạo sheet Lab mới */}
            <NewSheetModal
                open={showAddSource}
                templates={newSheetTemplates}
                value={newSource}
                onChange={(updater) => setNewSource((prev) => {
                    const next = updater(prev);
                    // Chuẩn hoá key theo quy ước Lab: luôn tiền tố lab_
                    if (next.key !== prev.key) return { ...next, key: normalizeLabKey(next.key) };
                    return next;
                })}
                onClose={() => setShowAddSource(false)}
                onSubmit={submitNewSource}
                saving={busy}
                title="Tạo sheet Lab mới"
                description="Tự tạo bảng SQL (18 cột chuẩn Lab) + đăng ký vào danh mục. Xong là xem + nhập liệu ngay."
                submitLabel="Tạo sheet"
            />

            {/* Modal quản lý / xoá sheet Lab */}
            <DeleteSheetModal
                open={showDeleteSource}
                sources={sources}
                deleteTarget={deleteTarget}
                confirmName={confirmName}
                onSelectTarget={(s) => { setDeleteTarget(s); setConfirmName(''); }}
                onConfirmNameChange={setConfirmName}
                onResetTarget={() => { setDeleteTarget(null); setConfirmName(''); }}
                onClose={() => setShowDeleteSource(false)}
                onSubmit={submitDeleteSource}
                deleting={deleting}
                fallbackSources={LAB_FALLBACK_SOURCES}
                itemNoun="sheet"
                title="Quản lý / Xóa Sheet Lab"
            />

            {/* Modal sửa metadata header của sheet Lab (chỉ Admin & Warehouse) */}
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
                    onClick={() => navigate('/lab-view')}
                    className="text-sm font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                >
                    ← Về Dữ liệu Lab
                </button>
            </div>
        </div>
    );
}
