import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Zap,
    Eye,
    Wrench,
    Layers,
    RefreshCw,
    ExternalLink,
    Presentation,
    MonitorPlay,
    Search,
    X,
    LayoutGrid,
    List,
    Folder,
    Calendar,
    HardDrive,
    FileSearch,
    ArrowUpDown,
} from 'lucide-react';
import { fetchErrorReports, syncErrorReports } from '../services/reportService';
import { useToast } from '../hooks/useToast';

const VIEW_MODE_STORAGE_KEY = 'faca_reports_view_mode';

// Danh mục lỗi — tương ứng category_code trong dbo.PresentationReports (do scannerService phân loại).
// Tên danh mục là tiếng Anh (Electrical / Optical / Mechanical) và trùng với giá trị query ?category=
const CATEGORIES = [
    { code: 'Electrical', label: 'Electrical', icon: Zap },
    { code: 'Optical', label: 'Optical', icon: Eye },
    { code: 'Mechanical', label: 'Mechanical', icon: Wrench },
];

// Chuẩn hóa mã danh mục (bao gồm mã cũ LOI_* cho dữ liệu cache trước khi sync lại)
const CATEGORY_CANONICAL = {
    Electrical: 'Electrical',
    Optical: 'Optical',
    Mechanical: 'Mechanical',
    LOI_DIEN: 'Electrical',
    LOI_QUANG: 'Optical',
    LOI_CO: 'Mechanical',
};

const CATEGORY_BADGE_STYLES = {
    Electrical: {
        className: 'bg-amber-50 text-amber-700 border-amber-200',
        icon: Zap,
    },
    Optical: {
        className: 'bg-blue-50 text-blue-700 border-blue-200',
        icon: Eye,
    },
    Mechanical: {
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        icon: Wrench,
    },
};

function getCategoryMeta(categoryCode, fallbackLabel) {
    const canonical = CATEGORY_CANONICAL[categoryCode];
    if (canonical && CATEGORY_BADGE_STYLES[canonical]) {
        return {
            label: canonical,
            ...CATEGORY_BADGE_STYLES[canonical],
        };
    }
    return {
        label: fallbackLabel,
        className: 'bg-slate-100 text-slate-600 border-slate-200',
        icon: Layers,
    };
}

function formatDateDDMMYYYY(value) {
    if (!value) return '—';
    const str = String(value).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    const parsed = new Date(str);
    if (Number.isNaN(parsed.getTime())) return str.slice(0, 10);
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function formatFileSize(sizeMb) {
    if (sizeMb === null || sizeMb === undefined || sizeMb === '') return '—';
    const num = Number(sizeMb);
    if (Number.isNaN(num)) return `${sizeMb} MB`;
    return `${num.toFixed(num >= 10 ? 1 : 2)} MB`;
}

function getTimestamp(value) {
    if (!value) return 0;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? 0 : t;
}

/**
 * Thư viện báo cáo lỗi PowerPoint (Electrical / Optical / Mechanical).
 * Dữ liệu lấy từ GET /api/reports (cache bảng PresentationReports).
 * Click thẻ/dòng hoặc nút SharePoint → mở THẲNG file .pptx trên trình duyệt (sharepoint_web_url = PowerPoint Online, ?web=1);
 * nút "PowerPoint" → mở bằng ứng dụng PowerPoint Desktop (powerpoint_app_url = ms-powerpoint:...).
 */
const ErrorReportsPage = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();

    // Đọc query ?category= (Electrical / Optical / Mechanical); thiếu hoặc 'All' = xem tất cả
    const rawCategory = searchParams.get('category') || 'All';
    const category = CATEGORIES.some((cat) => cat.code === rawCategory) ? rawCategory : 'All';
    const search = searchParams.get('search') || '';

    const [reports, setReports] = useState([]);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [searchInput, setSearchInput] = useState(search);
    const [reloadKey, setReloadKey] = useState(0);
    const [sortBy, setSortBy] = useState('newest');
    const [categoryCounts, setCategoryCounts] = useState(null);
    const [viewMode, setViewMode] = useState(() => {
        try {
            const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
            return saved === 'list' ? 'list' : 'grid';
        } catch {
            return 'grid';
        }
    });

    const handleChangeViewMode = (mode) => {
        setViewMode(mode);
        try {
            localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
        } catch {
            // Bỏ qua nếu trình duyệt chặn localStorage
        }
    };

    // Nạp danh sách báo cáo mỗi khi đổi tab danh mục hoặc từ khóa tìm kiếm
    useEffect(() => {
        const controller = new AbortController();

        const loadReports = async () => {
            setLoading(true);
            try {
                const res = await fetchErrorReports(
                    { category, search: search || undefined },
                    { signal: controller.signal },
                );
                const list = res.data?.data || [];
                setReports(list);

                // Cập nhật bộ đếm từng nhóm khi đang tải toàn bộ danh sách (không lọc)
                if (category === 'All' && !search) {
                    const counts = { All: list.length, Electrical: 0, Optical: 0, Mechanical: 0 };
                    for (const item of list) {
                        const canon = CATEGORY_CANONICAL[item.category_code];
                        if (canon && Object.prototype.hasOwnProperty.call(counts, canon)) {
                            counts[canon] += 1;
                        }
                    }
                    setCategoryCounts(counts);
                }
            } catch (err) {
                if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                console.error('Không thể tải danh sách báo cáo PowerPoint:', err);
                setReports([]);
                toast.error(t('pages.loadFailReports'));
            } finally {
                setLoading(false);
            }
        };

        loadReports();
        return () => controller.abort();
        // toast không đưa vào deps: useToast trả object mới mỗi render -> tránh refetch lặp
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [category, search, reloadKey, t]);

    // Debounce ô tìm kiếm 400ms rồi ghi vào query string để URL luôn phản ánh bộ lọc
    useEffect(() => {
        const timer = setTimeout(() => {
            if (searchInput.trim() === search) return;
            const next = {};
            if (category !== 'All') next.category = category;
            if (searchInput.trim()) next.search = searchInput.trim();
            setSearchParams(next, { replace: true });
        }, 400);

        return () => clearTimeout(timer);
    }, [searchInput, search, category, setSearchParams]);

    // Chuyển tab danh mục (giữ nguyên từ khóa tìm kiếm hiện tại)
    const changeCategory = (code) => {
        const next = {};
        if (code !== 'All') next.category = code;
        if (search) next.search = search;
        setSearchParams(next);
    };

    const handleResetFilters = () => {
        setSearchInput('');
        setSearchParams({});
    };

    // POST /api/reports/sync — quét lại thư mục OneDrive local rồi tải lại danh sách
    const handleSync = async () => {
        setSyncing(true);
        try {
            const res = await syncErrorReports();
            const summary = res.data?.data || {};
            const total = summary.totalFiles ?? 0;
            const warnings = summary.warnings || [];

            if (warnings.length) {
                toast.error(`${t('pages.syncDone', { count: total })} ${warnings[0]}`);
            } else {
                toast.success(t('pages.syncDone', { count: total }));
            }
            setReloadKey((key) => key + 1);
        } catch (err) {
            console.error('Quét thư mục báo cáo thất bại:', err);
            toast.error(err.response?.data?.message || t('pages.syncFail'));
        } finally {
            setSyncing(false);
        }
    };

    // Mở THẲNG file PowerPoint Online trên trình duyệt (?web=1)
    const openReport = (report) => {
        if (!report.sharepoint_web_url) return;
        window.open(report.sharepoint_web_url, '_blank', 'noopener,noreferrer');
    };

    // Mở file bằng ứng dụng PowerPoint Desktop trên máy (protocol handler ms-powerpoint:ofe|u|...)
    const openInPowerPointApp = (report) => {
        if (!report.powerpoint_app_url) return;
        // Dùng location.assign(...) thay vì gán location.href để không vi phạm rule react-hooks/immutability
        window.location.assign(report.powerpoint_app_url);
    };

    const sortedReports = useMemo(() => {
        const list = [...reports];
        if (sortBy === 'oldest') {
            list.sort((a, b) => getTimestamp(a.last_modified) - getTimestamp(b.last_modified));
        } else if (sortBy === 'name_asc') {
            list.sort((a, b) =>
                String(a.file_name || '').localeCompare(String(b.file_name || ''), undefined, {
                    numeric: true,
                    sensitivity: 'base',
                }),
            );
        } else {
            // newest (default)
            list.sort((a, b) => getTimestamp(b.last_modified) - getTimestamp(a.last_modified));
        }
        return list;
    }, [reports, sortBy]);

    const currentCat = CATEGORIES.find((cat) => cat.code === category);
    const hasActiveFilters = category !== 'All' || Boolean(search);

    return (
        <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6">
            {/* Page Header & Filter/Search Bar Card */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-5 mb-5">
                {/* Top Row: Title + Count Pill + Rescan Button */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 text-[#C8102E] flex items-center justify-center shrink-0">
                            {currentCat ? <currentCat.icon size={20} /> : <Presentation size={20} />}
                        </div>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-xl font-semibold text-slate-900 tracking-tight m-0">
                                    {t('pages.reportsTitle')}
                                    {currentCat ? ` — ${currentCat.label}` : ''}
                                </h1>
                                {!loading && (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 tabular-nums whitespace-nowrap">
                                        {t('pages.reportsCount', { count: reports.length })}
                                    </span>
                                )}
                            </div>
                            <p className="text-sm text-slate-500 mt-0.5 mb-0">
                                {t('pages.reportsSubtitle')}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center shrink-0">
                        <button
                            type="button"
                            onClick={handleSync}
                            disabled={syncing}
                            className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-[#C8102E] hover:bg-[#A50034] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-medium shadow-xs transition-colors duration-150 cursor-pointer whitespace-nowrap"
                        >
                            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
                            <span>{syncing ? t('pages.syncing') : t('pages.syncNow')}</span>
                        </button>
                    </div>
                </div>

                {/* Bottom Row: Category Filters + Search + Sort + Grid/List Toggle */}
                <div className="border-t border-slate-100 pt-4 mt-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    {/* Category Filters */}
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => changeCategory('All')}
                            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-sm font-medium border transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                category === 'All'
                                    ? 'bg-[#C8102E] text-white border-[#C8102E] shadow-xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                            }`}
                        >
                            <Layers size={14} />
                            <span>{t('pages.allCategories')}</span>
                            {categoryCounts && (
                                <span
                                    className={`ml-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold tabular-nums ${
                                        category === 'All'
                                            ? 'bg-white/20 text-white'
                                            : 'bg-slate-100 text-slate-600'
                                    }`}
                                >
                                    {categoryCounts.All}
                                </span>
                            )}
                        </button>

                        {CATEGORIES.map((cat) => {
                            const active = category === cat.code;
                            const count = categoryCounts ? categoryCounts[cat.code] : null;
                            return (
                                <button
                                    key={cat.code}
                                    type="button"
                                    onClick={() => changeCategory(cat.code)}
                                    className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-sm font-medium border transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                        active
                                            ? 'bg-[#C8102E] text-white border-[#C8102E] shadow-xs'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                                    }`}
                                >
                                    <cat.icon size={14} />
                                    <span>{cat.label}</span>
                                    {count !== null && (
                                        <span
                                            className={`ml-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold tabular-nums ${
                                                active
                                                    ? 'bg-white/20 text-white'
                                                    : 'bg-slate-100 text-slate-600'
                                            }`}
                                        >
                                            {count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Right Controls: Search + Sort + View Mode */}
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Search Input */}
                        <div className="relative flex-1 sm:flex-initial min-w-[260px] sm:w-[320px]">
                            <Search
                                size={15}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                            />
                            <input
                                type="text"
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                placeholder={t('pages.searchReports')}
                                className="w-full h-9 pl-9 pr-8 rounded-md bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 transition-colors"
                            />
                            {searchInput && (
                                <button
                                    type="button"
                                    onClick={() => setSearchInput('')}
                                    title={t('pages.clearSearch')}
                                    aria-label={t('pages.clearSearch')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        {/* Sort Dropdown */}
                        <div className="relative inline-flex items-center">
                            <ArrowUpDown
                                size={14}
                                className="absolute left-2.5 text-slate-400 pointer-events-none"
                            />
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                aria-label="Sort reports"
                                className="h-9 pl-8 pr-7 rounded-md bg-white border border-slate-300 text-sm font-medium text-slate-700 focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer caret-transparent select-none [color-scheme:light]"
                            >
                                <option value="newest">{t('pages.sortNewest')}</option>
                                <option value="oldest">{t('pages.sortOldest')}</option>
                                <option value="name_asc">{t('pages.sortNameAsc')}</option>
                            </select>
                        </div>

                        {/* Grid / List View Switcher */}
                        <div
                            className="inline-flex items-center h-9 p-0.5 rounded-md bg-slate-100 border border-slate-200"
                            role="group"
                            aria-label="View mode"
                        >
                            <button
                                type="button"
                                onClick={() => handleChangeViewMode('grid')}
                                title={t('pages.viewGrid')}
                                aria-label={t('pages.viewGrid')}
                                className={`h-full px-2.5 rounded-[5px] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                                    viewMode === 'grid'
                                        ? 'bg-white text-[#C8102E] shadow-xs'
                                        : 'text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <LayoutGrid size={16} />
                            </button>
                            <button
                                type="button"
                                onClick={() => handleChangeViewMode('list')}
                                title={t('pages.viewList')}
                                aria-label={t('pages.viewList')}
                                className={`h-full px-2.5 rounded-[5px] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                                    viewMode === 'list'
                                        ? 'bg-white text-[#C8102E] shadow-xs'
                                        : 'text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <List size={16} />
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Content Area: Loading Skeleton / Empty State / Grid View / List View */}
            {loading ? (
                viewMode === 'list' ? (
                    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                        <div className="divide-y divide-slate-100">
                            {Array.from({ length: 6 }).map((_, idx) => (
                                <div
                                    key={idx}
                                    className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse"
                                >
                                    <div className="flex items-center gap-3 flex-1 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-slate-100 shrink-0" />
                                        <div className="h-4 bg-slate-100 rounded w-2/3" />
                                    </div>
                                    <div className="h-5 w-20 bg-slate-100 rounded-md hidden sm:block" />
                                    <div className="h-4 w-24 bg-slate-100 rounded hidden md:block" />
                                    <div className="h-4 w-16 bg-slate-100 rounded hidden lg:block" />
                                    <div className="h-7 w-36 bg-slate-100 rounded-md shrink-0" />
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {Array.from({ length: 6 }).map((_, idx) => (
                            <div
                                key={idx}
                                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs animate-pulse flex flex-col justify-between h-[184px]"
                            >
                                <div>
                                    <div className="flex items-start gap-3">
                                        <div className="w-9 h-9 rounded-lg bg-slate-100 shrink-0" />
                                        <div className="flex-1 space-y-2 pt-0.5">
                                            <div className="h-4 bg-slate-100 rounded w-11/12" />
                                            <div className="h-4 bg-slate-100 rounded w-3/5" />
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 mt-4">
                                        <div className="h-5 w-20 bg-slate-100 rounded-md" />
                                        <div className="h-5 w-28 bg-slate-100 rounded-md" />
                                    </div>
                                </div>
                                <div className="border-t border-slate-100 pt-3 mt-3 grid grid-cols-2 gap-2">
                                    <div className="h-8 bg-slate-100 rounded-md" />
                                    <div className="h-8 bg-slate-100 rounded-md" />
                                </div>
                            </div>
                        ))}
                    </div>
                )
            ) : sortedReports.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs py-14 px-6 text-center">
                    <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                        <FileSearch size={24} />
                    </div>
                    <p className="text-sm font-medium text-slate-700 m-0">
                        {hasActiveFilters ? t('pages.emptyReportsFiltered') : t('pages.emptyReports')}
                    </p>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
                        >
                            <X size={14} />
                            <span>{t('pages.resetFilters')}</span>
                        </button>
                    )}
                </div>
            ) : viewMode === 'list' ? (
                /* List View (Enterprise Table with Sticky Header) */
                <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                    <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
                        <table className="w-full text-left border-collapse">
                            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                                <tr>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 min-w-[280px]">
                                        {t('pages.colReportName')}
                                    </th>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap w-[130px]">
                                        {t('pages.colCategory')}
                                    </th>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap w-[180px]">
                                        {t('pages.colFolder')}
                                    </th>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap w-[110px]">
                                        {t('pages.colSize')}
                                    </th>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap w-[130px]">
                                        {t('pages.colUpdatedAt')}
                                    </th>
                                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap w-[220px]">
                                        {t('pages.colActions')}
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {sortedReports.map((report) => {
                                    const catMeta = getCategoryMeta(report.category_code, t('pages.catOther'));
                                    const CatIcon = catMeta.icon;
                                    return (
                                        <tr
                                            key={report.report_id}
                                            onClick={() => openReport(report)}
                                            className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                                        >
                                            <td className="py-3 px-4">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <div className="w-8 h-8 rounded-lg bg-orange-50 border border-orange-200/80 text-orange-600 flex items-center justify-center shrink-0">
                                                        <Presentation size={16} />
                                                    </div>
                                                    <span
                                                        className="text-sm font-medium text-slate-900 group-hover:text-[#C8102E] truncate max-w-[420px] transition-colors"
                                                        title={report.file_name}
                                                    >
                                                        {report.file_name}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="py-3 px-4 whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${catMeta.className}`}
                                                >
                                                    <CatIcon size={11} />
                                                    <span>{catMeta.label}</span>
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                {report.project_name ? (
                                                    <span
                                                        className="inline-flex items-center gap-1.5 text-xs text-slate-600 max-w-[170px]"
                                                        title={report.project_name}
                                                    >
                                                        <Folder size={13} className="text-slate-400 shrink-0" />
                                                        <span className="truncate">{report.project_name}</span>
                                                    </span>
                                                ) : (
                                                    <span className="text-xs text-slate-400">—</span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4 text-right text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap">
                                                {formatFileSize(report.file_size_mb)}
                                            </td>
                                            <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                                {formatDateDDMMYYYY(report.last_modified)}
                                            </td>
                                            <td
                                                className="py-3 px-4 text-right whitespace-nowrap"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => openReport(report)}
                                                        disabled={!report.sharepoint_web_url}
                                                        title={t('pages.openReport')}
                                                        className="h-7 px-2.5 rounded-md border border-rose-200 bg-rose-50/70 hover:bg-[#C8102E] hover:border-[#C8102E] text-[#C8102E] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors duration-150 cursor-pointer"
                                                    >
                                                        <ExternalLink size={12} />
                                                        <span>SharePoint</span>
                                                    </button>
                                                    {report.powerpoint_app_url && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openInPowerPointApp(report)}
                                                            title={t('pages.openInAppHint')}
                                                            className="h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors duration-150 cursor-pointer"
                                                        >
                                                            <MonitorPlay size={12} />
                                                            <span>PowerPoint</span>
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                /* Grid View: 3-Tier Equal-Height Enterprise Report Cards */
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {sortedReports.map((report) => {
                        const catMeta = getCategoryMeta(report.category_code, t('pages.catOther'));
                        const CatIcon = catMeta.icon;
                        return (
                            <div
                                key={report.report_id}
                                role="button"
                                tabIndex={0}
                                onClick={() => openReport(report)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        openReport(report);
                                    }
                                }}
                                className="group bg-white border border-slate-200 hover:border-[#C8102E]/40 rounded-xl p-4 shadow-xs hover:shadow-md transition-all duration-150 flex flex-col justify-between h-full cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C8102E]/25"
                            >
                                {/* Upper Section: Tier 1 + Tier 2 */}
                                <div>
                                    {/* Tier 1: File Icon + 2-Line Clamped Title + External Link Icon */}
                                    <div className="flex items-start gap-3">
                                        <div className="w-9 h-9 rounded-lg bg-orange-50 border border-orange-200/80 text-orange-600 flex items-center justify-center shrink-0 mt-0.5">
                                            <Presentation size={18} />
                                        </div>
                                        <h3
                                            className="flex-1 min-w-0 text-sm font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-[#C8102E] transition-colors m-0"
                                            title={report.file_name}
                                        >
                                            {report.file_name}
                                        </h3>
                                        <ExternalLink
                                            size={15}
                                            className="text-slate-400 group-hover:text-[#C8102E] shrink-0 mt-0.5 transition-colors"
                                        />
                                    </div>

                                    {/* Tier 2: Semantic Category + Folder + File Size & Date */}
                                    <div className="mt-3.5 space-y-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${catMeta.className}`}
                                            >
                                                <CatIcon size={11} />
                                                <span>{catMeta.label}</span>
                                            </span>
                                            {report.project_name && (
                                                <span
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200/80 max-w-full"
                                                    title={report.project_name}
                                                >
                                                    <Folder size={11} className="text-slate-400 shrink-0" />
                                                    <span className="truncate">{report.project_name}</span>
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between gap-3 text-xs text-slate-500 pt-0.5">
                                            <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                                                <HardDrive size={12} className="text-slate-400 shrink-0" />
                                                <span>{formatFileSize(report.file_size_mb)}</span>
                                            </span>
                                            <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                                                <Calendar size={12} className="text-slate-400 shrink-0" />
                                                <span>{formatDateDDMMYYYY(report.last_modified)}</span>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Tier 3: Card Footer (2 Equal-Width Non-Wrapping Buttons) */}
                                <div
                                    className={`border-t border-slate-100 pt-3 mt-3.5 grid gap-2 ${
                                        report.powerpoint_app_url ? 'grid-cols-2' : 'grid-cols-1'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        disabled={!report.sharepoint_web_url}
                                        title={t('pages.openReport')}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            openReport(report);
                                        }}
                                        className="h-8 px-2.5 rounded-md border border-rose-200 bg-rose-50/70 hover:bg-[#C8102E] hover:border-[#C8102E] text-[#C8102E] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 cursor-pointer"
                                    >
                                        <ExternalLink size={13} className="shrink-0" />
                                        <span>SharePoint</span>
                                    </button>

                                    {report.powerpoint_app_url && (
                                        <button
                                            type="button"
                                            title={t('pages.openInAppHint')}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                openInPowerPointApp(report);
                                            }}
                                            className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 cursor-pointer"
                                        >
                                            <MonitorPlay size={13} className="shrink-0" />
                                            <span>PowerPoint</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default ErrorReportsPage;
