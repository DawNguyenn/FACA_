import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import WarehouseDataGrid from '../components/warehouse/WarehouseDataGrid';
import LeftoverToolbar from '../components/leftover/LeftoverToolbar';
import LeftoverNewModal from '../components/leftover/LeftoverNewModal';
import LeftoverDeleteModal from '../components/leftover/LeftoverDeleteModal';
import SheetHeaderCard from '../components/warehouse/SheetHeaderCard';
import SheetMetaModal from '../components/warehouse/SheetMetaModal';
import useSheetHeader from '../hooks/useSheetHeader';
import useLeftoverSources from '../hooks/useLeftoverSources';
import {
    LEFTOVER_FALLBACK_SOURCES,
    LEFTOVER_FALLBACK_TEMPLATES_MAP,
    leftoverColumnLabel,
    normalizeLeftoverKey,
} from '../components/leftover/leftoverConfig';
import { canEditWarehouse } from '../services/authUtils';
import {
    createWarehouseSource,
    deleteWarehouseSource,
} from '../services/warehouseService';

/**
 * LeftoverManagement — trang "Chỉnh sửa dữ liệu Leftover" (/leftover-management): bảng nhập liệu trực tiếp
 * (Excel-like) cho các sheet Leftover, tái sử dụng component & API của Warehouse.
 *
 *  - Dropdown chọn các sheet Leftover — dùng useLeftoverSources.
 *  - Bảng dữ liệu dùng CHUNG WarehouseDataGrid (component source-agnostic):
 *    gọi /warehouse/:source (list, bulk-save, CRUD dòng/cột, distinct) trên các sheet
 *    Leftover đã đăng ký trong dbo.Staging_Sources.
 *  - Nhãn cột Leftover đổi sang leftoverColumnLabel (từ điển riêng của Leftover).
 *  - Quản lý sheet (Tạo/Xoá) dùng LeftoverNewModal & LeftoverDeleteModal.
 *
 * Quyền sửa: chỉ Admin & Warehouse (canEditWarehouse) — các role khác chỉ xem.
 */
export default function LeftoverManagement() {
    const navigate = useNavigate();
    const canEdit = canEditWarehouse();

    const [search, setSearch] = useState('');
    const [actionMsg, setActionMsg] = useState(null);
    const [busy, setBusy] = useState(false);
    const [stats, setStats] = useState({ loaded: 0, visible: 0, columns: 0, loading: false });

    // ===== Modal: tạo sheet Leftover mới =====
    const [showAddSource, setShowAddSource] = useState(false);
    const [newSource, setNewSource] = useState({ key: '', label: '', templateKey: 'leftover' });
    // ===== Modal: quản lý / xoá sheet Leftover (có xác nhận để tránh xoá nhầm) =====
    const [showDeleteSource, setShowDeleteSource] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [confirmName, setConfirmName] = useState('');
    const [deleting, setDeleting] = useState(false);

    // Các sheet Leftover từ backend (lọc SourceKey "leftover_"), fallback danh sách cứng.
    const { sources, templates, source, setSource, reloadSources } = useLeftoverSources();
    const activeSource = sources.find((s) => s.key === source) || sources[0] || LEFTOVER_FALLBACK_SOURCES[0];

    // ===== Khối thông tin Header / Metadata của sheet Leftover (dùng chung API sheet meta) =====
    const {
        header: sheetHeader,
        loading: sheetHeaderLoading,
        error: sheetHeaderError,
        reload: reloadSheetHeader,
    } = useSheetHeader(source);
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

    const notify = (msg, ok = true) => {
        setActionMsg({ ok, msg });
        setTimeout(() => setActionMsg(null), 4000);
    };

    const handleStatsChange = useCallback((s) => setStats(s), []);

    // Đổi sheet Leftover: xoá từ khóa tìm kiếm để không lọc nhầm sang sheet mới
    const handleSelectSource = (key) => {
        setSearch('');
        setSource(key);
    };

    // ===== Tạo sheet Leftover mới (tự tạo bảng SQL theo template leftover) =====
    const submitNewSource = async () => {
        const key = normalizeLeftoverKey(newSource.key);
        if (!key || !newSource.label.trim()) {
            notify('Nhập key + tên hiển thị (vd key=leftover_qc_y27, tên=QC Y27).', false);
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
                notify(res.message || 'Đã tạo sheet Leftover mới.');
                setShowAddSource(false);
                setNewSource({ key: '', label: '', templateKey: 'leftover' });
                // Tự đồng bộ danh mục sheet + chọn sheet mới vừa tạo
                const createdKey = res.source && res.source.key;
                await reloadSources(createdKey || undefined);
            } else {
                notify(res.message || 'Tạo sheet Leftover thất bại.', false);
            }
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally {
            setBusy(false);
        }
    };

    // ===== Xoá sheet Leftover (chỉ Admin & Warehouse, phải gõ đúng tên để xác nhận) =====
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
                notify(res.message || 'Đã xoá sheet Leftover.');
                setShowDeleteSource(false);
                setDeleteTarget(null);
                setConfirmName('');
                setSearch('');
                await reloadSources();
            } else {
                notify(res.message || 'Xoá sheet Leftover thất bại.', false);
            }
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally {
            setDeleting(false);
        }
    };

    // Templates cho modal tạo sheet: ưu tiên backend, fallback map của Leftover
   const newSheetTemplates = templates && Object.keys(templates).length
    ? templates
    : LEFTOVER_FALLBACK_TEMPLATES_MAP;
    
    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            {/* Thanh công cụ: tìm kiếm + chọn sheet Leftover + thông tin trạng thái bảng */}
            <LeftoverToolbar
                title="Chỉnh sửa dữ liệu Leftover"
                subtitle="Quản lý Leftover"
                accent="emerald"
                showSheetActions={true}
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

            {/* Bảng nhập liệu Leftover — dùng chung WarehouseDataGrid */}
            <WarehouseDataGrid
                key={activeSource.key}
                source={activeSource.key}
                sourceInfo={{ label: activeSource.label, table: activeSource.table }}
                canEdit={canEdit}
                labelFor={leftoverColumnLabel}
                search={search}
                onStatsChange={handleStatsChange}
            />

            {/* Modal tạo sheet Leftover mới */}
            <LeftoverNewModal
                open={showAddSource}
                templates={newSheetTemplates}
                value={newSource}
                onChange={setNewSource}
                onClose={() => setShowAddSource(false)}
                onSubmit={submitNewSource}
                saving={busy}
            />

            {/* Modal quản lý / xoá sheet Leftover */}
            <LeftoverDeleteModal
                open={showDeleteSource}
                sources={sources}
                deleteTarget={deleteTarget}
                confirmName={confirmName}
                onSelectTarget={(s) => {
                    setDeleteTarget(s);
                    setConfirmName('');
                }}
                onConfirmNameChange={setConfirmName}
                onResetTarget={() => {
                    setDeleteTarget(null);
                    setConfirmName('');
                }}
                onClose={() => setShowDeleteSource(false)}
                onSubmit={submitDeleteSource}
                deleting={deleting}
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
                    ← Về Dữ liệu Leftover
                </button>
            </div>
        </div>
    );
}