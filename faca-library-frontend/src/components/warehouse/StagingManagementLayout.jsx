import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import WarehouseDataGrid from './WarehouseDataGrid';
import SheetHeaderCard from './SheetHeaderCard';
import SheetMetaModal from './SheetMetaModal';
import NewSheetModal from './NewSheetModal';
import DeleteSheetModal from './DeleteSheetModal';
import useSheetHeader from '../../hooks/useSheetHeader';
import useSheetHeaderCollapse from '../../hooks/useSheetHeaderCollapse';
import { createWarehouseSource, deleteWarehouseSource } from '../../services/warehouseService';

/**
 * StagingManagementLayout — shared Excel-like management layout for Warehouse, Lab, and Leftover.
 * Handles search, sheet creation/deletion, metadata editing, and WarehouseDataGrid integration.
 */
export default function StagingManagementLayout({
    sources,
    templates,
    source,
    setSource,
    reloadSources,
    fallbackSources,
    fallbackTemplatesMap,
    systemKeys,
    defaultTemplateKey,
    normalizeKey,
    canEdit = true,
    storageCollapseKey,
    headerAccent,
    labelFor,
    renderToolbar,
    newModalConfig = {},
    deleteModalConfig = {},
    messages = {},
    backLink = null,
}) {
    const navigate = useNavigate();
    const [search, setSearch] = useState('');
    const [actionMsg, setActionMsg] = useState(null);
    const [busy, setBusy] = useState(false);
    const [stats, setStats] = useState({ loaded: 0, visible: 0, columns: 0, loading: false });

    const [showAddSheet, setShowAddSheet] = useState(false);
    const [newSheet, setNewSheet] = useState({ key: '', label: '', templateKey: defaultTemplateKey });
    const [showDeleteSheet, setShowDeleteSheet] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [confirmName, setConfirmName] = useState('');
    const [deleting, setDeleting] = useState(false);

    const activeSource = sources.find((s) => s.key === source) || sources[0] || fallbackSources[0];

    const {
        header: sheetHeader,
        loading: sheetHeaderLoading,
        error: sheetHeaderError,
        reload: reloadSheetHeader,
    } = useSheetHeader(source);
    const [headerCollapsed, toggleHeaderCollapsed] = useSheetHeaderCollapse(storageCollapseKey);
    const [showMeta, setShowMeta] = useState(false);

    const notify = (msg, ok = true) => {
        setActionMsg({ ok, msg });
        setTimeout(() => setActionMsg(null), 4000);
    };

    const handleStatsChange = useCallback((s) => setStats(s), []);

    const handleSelectSource = (key) => {
        setSearch('');
        setSource(key);
    };

    const handleNewSheetChange = (updater) => {
        setNewSheet((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : updater;
            if (normalizeKey && next.key !== prev.key) {
                return { ...next, key: normalizeKey(next.key) };
            }
            return next;
        });
    };

    const submitNewSheet = async () => {
        const key = normalizeKey ? normalizeKey(newSheet.key) : newSheet.key.trim().toLowerCase();
        if (!key || !newSheet.label.trim()) {
            notify(messages.invalidNew || 'Nhập key + tên hiển thị.', false);
            return;
        }
        setBusy(true);
        try {
            const res = await createWarehouseSource({
                key,
                label: newSheet.label.trim(),
                templateKey: newSheet.templateKey,
            });
            if (res.success) {
                notify(res.message || messages.createOk || 'Đã tạo sheet mới.');
                setShowAddSheet(false);
                setNewSheet({ key: '', label: '', templateKey: defaultTemplateKey });
                const createdKey = res.source && res.source.key;
                await reloadSources(createdKey || undefined);
            } else {
                notify(res.message || messages.createFail || 'Tạo sheet thất bại.', false);
            }
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally {
            setBusy(false);
        }
    };

    const submitDeleteSheet = async () => {
        if (!deleteTarget) return;
        if (confirmName.trim() !== String(deleteTarget.label).trim()) {
            notify('Tên xác nhận không khớp. Hãy gõ đúng tên hiển thị của sheet.', false);
            return;
        }
        setDeleting(true);
        try {
            const res = await deleteWarehouseSource(deleteTarget.key);
            if (res.success) {
                notify(res.message || messages.deleteOk || 'Đã xoá sheet.');
                setShowDeleteSheet(false);
                setDeleteTarget(null);
                setConfirmName('');
                setSearch('');
                await reloadSources();
            } else {
                notify(res.message || messages.deleteFail || 'Xoá sheet thất bại.', false);
            }
        } catch (err) {
            notify(err.response?.data?.message || err.message || 'Không thể kết nối backend.', false);
        } finally {
            setDeleting(false);
        }
    };

    const effectiveTemplates =
        templates && Object.keys(templates).length
            ? templates
            : (fallbackTemplatesMap || {});

    return (
        <div className="mx-auto max-w-7xl px-4 py-8">
            {renderToolbar({
                activeSource,
                loading: busy || stats.loading,
                canEdit,
                search,
                onSearchChange: setSearch,
                totalRows: search.trim() ? stats.visible : stats.loaded,
                sources,
                source,
                onSelectSource: handleSelectSource,
                onOpenDelete: () => setShowDeleteSheet(true),
                onOpenAdd: () => setShowAddSheet(true),
                actionMsg,
            })}

            <SheetHeaderCard
                header={sheetHeader}
                loading={sheetHeaderLoading}
                error={sheetHeaderError}
                collapsed={headerCollapsed}
                onToggleCollapse={toggleHeaderCollapsed}
                canEdit={canEdit}
                onEdit={() => setShowMeta(true)}
                accent={headerAccent}
            />

            <WarehouseDataGrid
                key={activeSource.key}
                source={activeSource.key}
                sourceInfo={{ label: activeSource.label, table: activeSource.table }}
                canEdit={canEdit}
                labelFor={labelFor}
                search={search}
                onStatsChange={handleStatsChange}
            />

            <NewSheetModal
                open={showAddSheet}
                templates={effectiveTemplates}
                value={newSheet}
                onChange={handleNewSheetChange}
                onClose={() => setShowAddSheet(false)}
                onSubmit={submitNewSheet}
                saving={busy}
                title={newModalConfig.title}
                description={newModalConfig.description}
                submitLabel={newModalConfig.submitLabel}
            />

            <DeleteSheetModal
                open={showDeleteSheet}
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
                onClose={() => setShowDeleteSheet(false)}
                onSubmit={submitDeleteSheet}
                deleting={deleting}
                fallbackSources={fallbackSources}
                systemKeys={systemKeys}
                itemNoun={deleteModalConfig.itemNoun}
                title={deleteModalConfig.title}
                description={deleteModalConfig.description}
            />

            {showMeta && (
                <SheetMetaModal
                    source={activeSource.key}
                    header={sheetHeader}
                    onClose={() => setShowMeta(false)}
                    onSaved={() => reloadSheetHeader()}
                />
            )}

            {backLink && (
                <div className="mt-4">
                    <button
                        type="button"
                        onClick={() => navigate(backLink.to)}
                        className="text-sm font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                    >
                        {backLink.label}
                    </button>
                </div>
            )}
        </div>
    );
}
