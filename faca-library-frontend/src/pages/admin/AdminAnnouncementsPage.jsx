import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertTriangle,
    Edit3,
    Eye,
    EyeOff,
    Inbox,
    Megaphone,
    Pin,
    PinOff,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import {
    PageContainer,
    PageContentCard,
    PageHeaderCard,
} from '../../components/common/PageContainer';
import {
    createAnnouncement,
    deleteAnnouncement,
    fetchAdminAnnouncements,
    togglePinAnnouncement,
    updateAnnouncement,
} from '../../services/announcementService';
import { useToast } from '../../hooks/useToast';
import { parseVnDate } from '../../utils/vnDateTime';

const CATEGORY_OPTIONS = ['Chung', 'Quy định', 'Hệ thống', 'Bảo trì'];
const PRIORITY_OPTIONS = ['NORMAL', 'HIGH', 'URGENT'];

const EMPTY_FORM = {
    Title: '',
    Category: 'Chung',
    Priority: 'NORMAL',
    Summary: '',
    Content: '',
    ExpiresAt: '',
    IsPinned: false,
    IsPublished: true,
};

const pad2 = (n) => String(n).padStart(2, '0');

const formatDateTime = (raw) => {
    if (!raw) return '—';
    const d = parseVnDate(raw);
    if (!d) return '—';
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const toDatetimeLocalValue = (raw) => {
    if (!raw) return '';
    const d = parseVnDate(raw);
    if (!d) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const isExpired = (item) => {
    if (!item?.ExpiresAt) return false;
    const d = parseVnDate(item.ExpiresAt);
    return Boolean(d && d.getTime() <= Date.now());
};

export default function AdminAnnouncementsPage() {
    const { t } = useTranslation();
    const toast = useToast();

    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [filterCategory, setFilterCategory] = useState('ALL');
    const [filterStatus, setFilterStatus] = useState('ALL');

    const [modalOpen, setModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [form, setForm] = useState(EMPTY_FORM);
    const [submitting, setSubmitting] = useState(false);

    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    const triggerReload = () => setReloadKey((k) => k + 1);

    useEffect(() => {
        const controller = new AbortController();
        const fetchAll = async () => {
            setLoading(true);
            try {
                const res = await fetchAdminAnnouncements({ signal: controller.signal });
                setItems(Array.isArray(res.data?.data) ? res.data.data : []);
            } catch (err) {
                if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
                    console.error('[AdminAnnouncements] Lỗi tải danh sách:', err);
                    toast.error(err?.response?.data?.message || 'Không thể tải danh sách thông báo.');
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };
        fetchAll();
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadKey]);

    const filteredItems = useMemo(() => {
        const q = search.trim().toLowerCase();
        return items.filter((item) => {
            if (filterCategory !== 'ALL' && item.Category !== filterCategory) return false;
            if (filterStatus === 'PUBLISHED' && (!item.IsPublished || isExpired(item))) return false;
            if (filterStatus === 'HIDDEN' && item.IsPublished) return false;
            if (filterStatus === 'EXPIRED' && !isExpired(item)) return false;
            if (q) {
                const hay = `${item.Title || ''} ${item.Summary || ''} ${item.Content || ''} ${item.CreatedBy || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [items, search, filterCategory, filterStatus]);

    const openCreateModal = () => {
        setEditingItem(null);
        setForm(EMPTY_FORM);
        setModalOpen(true);
    };

    const openEditModal = (item) => {
        setEditingItem(item);
        setForm({
            Title: item.Title || '',
            Category: item.Category || 'Chung',
            Priority: item.Priority || 'NORMAL',
            Summary: item.Summary || '',
            Content: item.Content || '',
            ExpiresAt: toDatetimeLocalValue(item.ExpiresAt),
            IsPinned: Boolean(item.IsPinned),
            IsPublished: Boolean(item.IsPublished),
        });
        setModalOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.Title.trim()) {
            toast.error('Vui lòng nhập tiêu đề thông báo.');
            return;
        }
        if (!form.Content.trim()) {
            toast.error('Vui lòng nhập nội dung thông báo.');
            return;
        }

        setSubmitting(true);
        try {
            const payload = {
                Title: form.Title.trim(),
                Category: form.Category,
                Priority: form.Priority,
                Summary: form.Summary.trim(),
                Content: form.Content.trim(),
                ExpiresAt: form.ExpiresAt ? form.ExpiresAt.trim() : null,
                IsPinned: form.IsPinned,
                IsPublished: form.IsPublished,
            };

            if (editingItem) {
                await updateAnnouncement(editingItem.Id, payload);
                toast.success('Đã cập nhật thông báo thành công.');
            } else {
                await createAnnouncement(payload);
                toast.success('Đã đăng thông báo mới thành công.');
            }
            setModalOpen(false);
            triggerReload();
        } catch (err) {
            console.error('[AdminAnnouncements] Lỗi lưu thông báo:', err);
            toast.error(err?.response?.data?.message || 'Không thể lưu thông báo.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleTogglePin = async (item) => {
        try {
            const res = await togglePinAnnouncement(item.Id);
            toast.success(res.data?.message || 'Đã cập nhật trạng thái ghim.');
            triggerReload();
        } catch (err) {
            console.error('[AdminAnnouncements] Lỗi ghim thông báo:', err);
            toast.error(err?.response?.data?.message || 'Không thể cập nhật trạng thái ghim.');
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await deleteAnnouncement(deleteTarget.Id);
            toast.success('Đã xóa thông báo.');
            setDeleteTarget(null);
            triggerReload();
        } catch (err) {
            console.error('[AdminAnnouncements] Lỗi xóa thông báo:', err);
            toast.error(err?.response?.data?.message || 'Không thể xóa thông báo.');
        } finally {
            setDeleting(false);
        }
    };

    const renderPriorityBadge = (priority) => {
        const upper = String(priority || 'NORMAL').toUpperCase();
        if (upper === 'URGENT') {
            return (
                <span className="inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                    {t('announcements.priorityUrgent')}
                </span>
            );
        }
        if (upper === 'HIGH') {
            return (
                <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                    {t('announcements.priorityHigh')}
                </span>
            );
        }
        return (
            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
                {t('announcements.priorityNormal')}
            </span>
        );
    };

    const renderStatusBadge = (item) => {
        if (!item.IsPublished) {
            return (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    <EyeOff size={12} />
                    <span>{t('announcements.statusHidden')}</span>
                </span>
            );
        }
        if (isExpired(item)) {
            return (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                    <span>{t('announcements.statusExpired')}</span>
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                <Eye size={12} />
                <span>{t('announcements.statusPublished')}</span>
            </span>
        );
    };

    return (
        <PageContainer>
            <PageHeaderCard
                accent="rose"
                icon={<Megaphone size={22} />}
                title={t('announcements.adminTitle')}
                subtitle={t('announcements.adminSubtitle')}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={triggerReload}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                            <span>{t('announcements.refreshBtn')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={openCreateModal}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C8102E] px-3.5 text-xs font-semibold text-white hover:bg-[#A60D26] cursor-pointer border-0"
                        >
                            <Plus size={15} />
                            <span>{t('announcements.createBtn')}</span>
                        </button>
                    </div>
                }
                filters={
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative">
                            <Search
                                size={14}
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                            />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Tìm tiêu đề, nội dung, người đăng..."
                                className="h-9 w-64 rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-800 focus:border-[#C8102E] focus:outline-none"
                            />
                        </div>

                        <select
                            value={filterCategory}
                            onChange={(e) => setFilterCategory(e.target.value)}
                            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-[#C8102E] focus:outline-none"
                        >
                            <option value="ALL">Tất cả phân loại</option>
                            {CATEGORY_OPTIONS.map((c) => (
                                <option key={c} value={c}>
                                    {c}
                                </option>
                            ))}
                        </select>

                        <select
                            value={filterStatus}
                            onChange={(e) => setFilterStatus(e.target.value)}
                            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-[#C8102E] focus:outline-none"
                        >
                            <option value="ALL">Tất cả trạng thái</option>
                            <option value="PUBLISHED">{t('announcements.statusPublished')}</option>
                            <option value="HIDDEN">{t('announcements.statusHidden')}</option>
                            <option value="EXPIRED">{t('announcements.statusExpired')}</option>
                        </select>
                    </div>
                }
            />

            <PageContentCard>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] border-collapse text-left">
                        <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                <th className="px-4 py-3 w-[36%]">{t('announcements.colTitle')}</th>
                                <th className="px-4 py-3 w-[11%]">{t('announcements.colCategory')}</th>
                                <th className="px-4 py-3 w-[11%]">{t('announcements.colPriority')}</th>
                                <th className="px-4 py-3 w-[13%]">{t('announcements.colStatus')}</th>
                                <th className="px-4 py-3 w-[8%] text-center">{t('announcements.colPinned')}</th>
                                <th className="px-4 py-3 w-[13%]">{t('announcements.colPublishedAt')}</th>
                                <th className="px-4 py-3 w-[8%] text-right">{t('announcements.colActions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-sm">
                            {loading ? (
                                Array.from({ length: 4 }).map((_, idx) => (
                                    <tr key={`adm-sk-${idx}`}>
                                        <td colSpan={7} className="px-4 py-3.5">
                                            <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                                        </td>
                                    </tr>
                                ))
                            ) : filteredItems.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                                        <Inbox size={26} className="mx-auto mb-2 text-slate-400" />
                                        <div className="text-sm font-medium text-slate-700">
                                            {t('announcements.emptyTitle')}
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                filteredItems.map((item) => (
                                    <tr key={item.Id} className="hover:bg-slate-50/80 transition-colors">
                                        <td className="px-4 py-3">
                                            <div className="font-semibold text-slate-900 line-clamp-1" title={item.Title}>
                                                {item.Title}
                                            </div>
                                            {item.Summary && (
                                                <div className="mt-0.5 text-xs text-slate-500 line-clamp-1" title={item.Summary}>
                                                    {item.Summary}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-xs font-medium text-slate-700">
                                            {item.Category || 'Chung'}
                                        </td>
                                        <td className="px-4 py-3">{renderPriorityBadge(item.Priority)}</td>
                                        <td className="px-4 py-3">{renderStatusBadge(item)}</td>
                                        <td className="px-4 py-3 text-center">
                                            {item.IsPinned ? (
                                                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-rose-50 text-[#C8102E]">
                                                    <Pin size={13} />
                                                </span>
                                            ) : (
                                                <span className="text-slate-300">—</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-xs text-slate-600" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                            <div>{formatDateTime(item.PublishedAt || item.CreatedAt)}</div>
                                            {item.CreatedBy && (
                                                <div className="text-[11px] text-slate-400">{item.CreatedBy}</div>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <div className="inline-flex items-center justify-end gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePin(item)}
                                                    title={item.IsPinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md border cursor-pointer transition-colors ${
                                                        item.IsPinned
                                                            ? 'border-rose-200 bg-rose-50 text-[#C8102E] hover:bg-rose-100'
                                                            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800'
                                                    }`}
                                                >
                                                    {item.IsPinned ? <PinOff size={13} /> : <Pin size={13} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(item)}
                                                    title={t('common.edit')}
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 cursor-pointer"
                                                >
                                                    <Edit3 size={13} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setDeleteTarget(item)}
                                                    title={t('announcements.deleteBtn')}
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </PageContentCard>

            {/* ====== Modal Tạo / Sửa thông báo ====== */}
            {modalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
                    onClick={() => !submitting && setModalOpen(false)}
                >
                    <div
                        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                            <h2 className="m-0 text-base font-bold text-slate-900">
                                {editingItem
                                    ? t('announcements.modalEditTitle')
                                    : t('announcements.modalCreateTitle')}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
                            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        {t('announcements.fieldTitle')} <span className="text-[#C8102E]">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        maxLength={300}
                                        value={form.Title}
                                        onChange={(e) => setForm((f) => ({ ...f, Title: e.target.value }))}
                                        placeholder={t('announcements.fieldTitlePlaceholder')}
                                        className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#C8102E] focus:outline-none"
                                    />
                                </div>

                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            {t('announcements.fieldCategory')}
                                        </label>
                                        <select
                                            value={form.Category}
                                            onChange={(e) => setForm((f) => ({ ...f, Category: e.target.value }))}
                                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-[#C8102E] focus:outline-none"
                                        >
                                            {CATEGORY_OPTIONS.map((c) => (
                                                <option key={c} value={c}>
                                                    {c}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            {t('announcements.fieldPriority')}
                                        </label>
                                        <select
                                            value={form.Priority}
                                            onChange={(e) => setForm((f) => ({ ...f, Priority: e.target.value }))}
                                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-[#C8102E] focus:outline-none"
                                        >
                                            {PRIORITY_OPTIONS.map((p) => (
                                                <option key={p} value={p}>
                                                    {p === 'URGENT'
                                                        ? t('announcements.priorityUrgent')
                                                        : p === 'HIGH'
                                                          ? t('announcements.priorityHigh')
                                                          : t('announcements.priorityNormal')}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            {t('announcements.fieldExpiresAt')}
                                        </label>
                                        <input
                                            type="datetime-local"
                                            value={form.ExpiresAt}
                                            onChange={(e) => setForm((f) => ({ ...f, ExpiresAt: e.target.value }))}
                                            className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-800 focus:border-[#C8102E] focus:outline-none"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        {t('announcements.fieldSummary')}
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={500}
                                        value={form.Summary}
                                        onChange={(e) => setForm((f) => ({ ...f, Summary: e.target.value }))}
                                        placeholder={t('announcements.fieldSummaryPlaceholder')}
                                        className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#C8102E] focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        {t('announcements.fieldContent')} <span className="text-[#C8102E]">*</span>
                                    </label>
                                    <textarea
                                        required
                                        rows={6}
                                        value={form.Content}
                                        onChange={(e) => setForm((f) => ({ ...f, Content: e.target.value }))}
                                        placeholder={t('announcements.fieldContentPlaceholder')}
                                        className="w-full rounded-lg border border-slate-300 p-3 text-sm leading-relaxed text-slate-900 focus:border-[#C8102E] focus:outline-none"
                                    />
                                </div>

                                <div className="flex flex-wrap items-center gap-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                        <input
                                            type="checkbox"
                                            checked={form.IsPinned}
                                            onChange={(e) => setForm((f) => ({ ...f, IsPinned: e.target.checked }))}
                                            className="h-4 w-4 accent-[#C8102E]"
                                        />
                                        <span>{t('announcements.fieldPinned')}</span>
                                    </label>

                                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                                        <input
                                            type="checkbox"
                                            checked={form.IsPublished}
                                            onChange={(e) => setForm((f) => ({ ...f, IsPublished: e.target.checked }))}
                                            className="h-4 w-4 accent-[#C8102E]"
                                        />
                                        <span>{t('announcements.fieldPublished')}</span>
                                    </label>
                                </div>
                            </div>

                            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                                <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => setModalOpen(false)}
                                    className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                    {t('common.cancel')}
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="h-9 rounded-lg border-0 bg-[#C8102E] px-4 text-xs font-semibold text-white hover:bg-[#A60D26] disabled:opacity-60 cursor-pointer"
                                >
                                    {submitting ? t('common.saving') : t('announcements.saveBtn')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ====== Modal xác nhận xóa ====== */}
            {deleteTarget && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
                    onClick={() => !deleting && setDeleteTarget(null)}
                >
                    <div
                        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                                <AlertTriangle size={18} />
                            </span>
                            <div>
                                <h3 className="m-0 text-sm font-bold text-slate-900">
                                    {t('announcements.deleteConfirmTitle')}
                                </h3>
                                <p className="mt-1 mb-0 text-xs leading-relaxed text-slate-600">
                                    {t('announcements.deleteConfirmDesc')}
                                </p>
                                <p className="mt-2 mb-0 text-xs font-semibold text-slate-800">
                                    “{deleteTarget.Title}”
                                </p>
                            </div>
                        </div>

                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setDeleteTarget(null)}
                                className="h-8 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                                {t('common.cancel')}
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={handleConfirmDelete}
                                className="h-8 rounded-lg border-0 bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                            >
                                {t('announcements.deleteBtn')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </PageContainer>
    );
}
