/**
 * SlideSearchPage — Tra cứu nội dung trong từng slide PowerPoint (Enterprise UI).
 * - Page Header + Search Bar trong card trắng chuẩn hệ thống (max-w-[1320px]).
 * - Cột trái (4/12): Bản rút gọn Danh mục lỗi lấy động từ DB (GET /api/slides/defect-summary)
 *   khi chưa tìm kiếm, và danh sách kết quả tìm kiếm kèm highlight từ khóa khi đã tìm.
 * - Cột phải (8/12): Trình xem trước Slide (Ảnh Lazy + PDF tìm text + Toàn màn hình)
 *   và khối Tổng quan 3 nhóm lỗi tương tác khi chưa chọn slide.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Search,
    AlertCircle,
    RefreshCw,
    FileText,
    Image as ImageIcon,
    Presentation,
    FileSearch,
    Download,
    Maximize,
    Clock,
    Trash2,
    MonitorPlay,
    ChevronRight,
    ChevronLeft,
    Layers,
    ExternalLink,
    X,
    ArrowLeft,
    Zap,
    Eye,
    Wrench,
    Folder,
} from 'lucide-react';
import { API_URL } from '../services/apiClient';
import { requestScopedToken } from '../services/authService';
import {
    searchSlides,
    reindexSlides,
    fetchReindexStatus,
    fetchDefectSummary,
} from '../services/slideService';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { PdfViewer, PdfSearchBar } from '../components/slides/PdfViewer';
import '../styles/Pages.css';

const CATEGORIES = [
    { code: 'Electrical', label: 'Electrical', icon: Zap },
    { code: 'Optical', label: 'Optical', icon: Eye },
    { code: 'Mechanical', label: 'Mechanical', icon: Wrench },
];

const CATEGORY_CANONICAL = {
    Electrical: 'Electrical',
    Optical: 'Optical',
    Mechanical: 'Mechanical',
    LOI_DIEN: 'Electrical',
    LOI_QUANG: 'Optical',
    LOI_CO: 'Mechanical',
};

const CATEGORY_STYLES = {
    Electrical: {
        badge: 'bg-amber-50 text-amber-700 border-amber-200',
        pillActive: 'bg-amber-600 text-white border-amber-600',
        icon: Zap,
    },
    Optical: {
        badge: 'bg-blue-50 text-blue-700 border-blue-200',
        pillActive: 'bg-blue-600 text-white border-blue-600',
        icon: Eye,
    },
    Mechanical: {
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        pillActive: 'bg-emerald-600 text-white border-emerald-600',
        icon: Wrench,
    },
};

const EMPTY_PDF_MATCHES = { total: 0, pages: [] };
const RECENT_KEY = 'slide-recent-searches';
const MAX_RECENT = 6;
const SEARCH_PAGE_SIZE = 30;
const STATIC_ORIGIN = String(API_URL || '').replace(/\/api\/?$/i, '');

function getCategoryMeta(code, fallbackLabel) {
    const canon = CATEGORY_CANONICAL[code];
    if (canon && CATEGORY_STYLES[canon]) {
        return { code: canon, label: canon, ...CATEGORY_STYLES[canon] };
    }
    return {
        code: 'Other',
        label: fallbackLabel,
        badge: 'bg-slate-100 text-slate-600 border-slate-200',
        icon: Layers,
    };
}

function folderOf(fullPath) {
    const s = String(fullPath || '').replace(/[\\/]+$/, '');
    const last = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    if (last <= 0) return '';
    const parent = s.slice(0, last).replace(/[\\/]+$/, '');
    const prev = Math.max(parent.lastIndexOf('\\'), parent.lastIndexOf('/'));
    return prev >= 0 ? parent.slice(prev + 1) : parent;
}

function pdfUrlOf(selected, mediaToken) {
    if (!selected || !selected.fileId || !mediaToken) return '';
    const qs = new URLSearchParams({ fileId: selected.fileId, token: mediaToken });
    return `${API_URL}/slides/pdf?${qs.toString()}`;
}

function buildSlideImageUrl(item, slideNo, mediaToken) {
    if (!item || !item.fileId) return '';
    const idx = Math.max(1, Number(slideNo) || Number(item.slideIndex) || 1);
    if (item.cachedImageUrl && idx === Math.max(1, Number(item.slideIndex) || 1)) {
        return `${STATIC_ORIGIN}${item.cachedImageUrl}`;
    }
    if (!mediaToken) return '';
    const qs = new URLSearchParams({ fileId: item.fileId, slideIndex: String(idx), token: mediaToken });
    if (item.reportId != null) qs.set('reportId', String(item.reportId));
    return `${API_URL}/slides/image?${qs.toString()}`;
}

function thumbUrlOf(item) {
    if (!item || !item.cachedImageUrl) return '';
    return `${STATIC_ORIGIN}${item.cachedImageUrl}`;
}

function loadRecent() {
    try {
        const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
        return Array.isArray(raw) ? raw.filter(Boolean).slice(0, MAX_RECENT) : [];
    } catch {
        return [];
    }
}

/** Highlight từ khóa trong snippet (case-insensitive). */
function HighlightedSnippet({ text, keyword }) {
    const str = String(text || '');
    const kw = String(keyword || '').trim();
    if (!str) return null;
    if (!kw) return <>{str}</>;
    let parts;
    try {
        const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        parts = str.split(new RegExp(`(${esc})`, 'gi'));
    } catch {
        return <>{str}</>;
    }
    const low = kw.toLowerCase();
    return (
        <>
            {parts.map((p, i) =>
                p.toLowerCase() === low ? (
                    <mark key={i} className="rounded bg-amber-100 px-0.5 font-semibold text-slate-900">
                        {p}
                    </mark>
                ) : (
                    <span key={i}>{p}</span>
                ),
            )}
        </>
    );
}

/** Thumbnail slide thu nhỏ (lazy + fallback icon). */
function SlideThumb({ item }) {
    const [failed, setFailed] = useState(false);
    const url = useMemo(() => thumbUrlOf(item), [item]);
    if (!url || failed) {
        return (
            <div className="slide-thumb slide-thumb-fallback" aria-hidden="true">
                <Presentation size={20} />
                <span className="tabular-nums">S{Math.max(1, Number(item?.slideIndex) || 1)}</span>
            </div>
        );
    }
    return (
        <div className="slide-thumb">
            <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
            <span className="slide-thumb-badge tabular-nums">
                S{Math.max(1, Number(item?.slideIndex) || 1)}
            </span>
        </div>
    );
}

/** Skeleton 1 card kết quả (cột trái). */
function ResultSkeleton() {
    return (
        <div className="slide-card-skel animate-pulse" aria-hidden="true">
            <div className="slide-thumb-skel" />
            <div className="slide-card-skel-body">
                <div className="h-3.5 w-3/4 rounded bg-slate-200" />
                <div className="mt-2 h-3 w-full rounded bg-slate-100" />
                <div className="mt-1.5 h-3 w-2/3 rounded bg-slate-100" />
            </div>
        </div>
    );
}

/** Skeleton cho danh sách Danh mục lỗi rút gọn. */
function DefectIndexSkeleton() {
    return (
        <div className="space-y-2 animate-pulse" aria-hidden="true">
            {Array.from({ length: 7 }).map((_, idx) => (
                <div
                    key={idx}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2.5"
                >
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className="h-4 w-36 rounded bg-slate-100" />
                        <div className="h-4 w-16 rounded bg-slate-100" />
                    </div>
                    <div className="h-4 w-14 rounded bg-slate-100 shrink-0" />
                </div>
            ))}
        </div>
    );
}

/** Khung xem ảnh Lazy Slide (mặc định) + tùy chọn PDF thủ công. */
function ViewerBody(props) {
    const {
        t,
        viewMode,
        setViewMode,
        pdfQuery,
        setPdfQuery,
        setPdfActive,
        pdfMatches,
        pdfActive,
        pdfStep,
        pdfUrl,
        selectedSlideNo,
        totalSlides,
        onStepSlide,
        pdfQueryDebounced,
        setPdfMatchState,
        pdfApiRef,
        imageUrl,
        imageLoading,
        imageError,
        selected,
        setLoadedUrl,
        setFailedUrl,
    } = props;
    const canPrev = selectedSlideNo > 1;
    const canNext = !totalSlides || selectedSlideNo < totalSlides;

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 sm:px-5">
                <div className="slide-mode-switch !m-0 !p-0" role="group" aria-label={t('pages.slideViewMode')}>
                    <button
                        type="button"
                        className={viewMode === 'image' ? 'active' : ''}
                        onClick={() => setViewMode('image')}
                    >
                        <ImageIcon size={13} />
                        <span>{t('pages.slideViewImage')}</span>
                    </button>
                    <button
                        type="button"
                        className={viewMode === 'pdf' ? 'active' : ''}
                        onClick={() => setViewMode('pdf')}
                    >
                        <FileSearch size={13} />
                        <span>{t('pages.slideViewPdf')}</span>
                    </button>
                </div>

                {viewMode === 'image' && (
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => onStepSlide(-1)}
                            disabled={!canPrev}
                            className="inline-flex items-center gap-1 h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                            <ChevronLeft size={14} />
                            <span>Trang trước</span>
                        </button>
                        <span className="inline-flex items-center h-8 rounded-md bg-slate-100 border border-slate-200/80 px-2.5 text-xs font-semibold text-slate-700 tabular-nums">
                            Slide #{selectedSlideNo}
                            {totalSlides ? ` / ${totalSlides}` : ''}
                        </span>
                        <button
                            type="button"
                            onClick={() => onStepSlide(1)}
                            disabled={!canNext}
                            className="inline-flex items-center gap-1 h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                            <span>Trang sau</span>
                            <ChevronRight size={14} />
                        </button>
                    </div>
                )}
            </div>

            <div className="px-4 py-4 sm:px-5 sm:pb-5">
                {viewMode === 'pdf' ? (
                    <div className="pdf-mode-wrap rounded-xl">
                        <PdfSearchBar
                            query={pdfQuery}
                            onQueryChange={(v) => {
                                setPdfQuery(v);
                                setPdfActive(0);
                            }}
                            total={pdfMatches.total}
                            activeIndex={pdfActive}
                            onPrev={() => pdfStep(-1)}
                            onNext={() => pdfStep(1)}
                            onClear={() => {
                                setPdfQuery('');
                                setPdfActive(0);
                            }}
                            t={t}
                        />
                        <PdfViewer
                            pdfUrl={pdfUrl}
                            initialPage={selectedSlideNo}
                            searchQuery={pdfQueryDebounced}
                            onMatchesChange={(m) => {
                                setPdfMatchState({ url: pdfUrl, data: m });
                                setPdfActive(0);
                            }}
                            activeMatchIndex={pdfActive}
                            apiRef={pdfApiRef}
                            t={t}
                        />
                    </div>
                ) : imageUrl ? (
                    <div className="slide-image-wrap rounded-xl">
                        {imageLoading && (
                            <div className="slide-viewer-fallback">
                                <span className="slide-spinner" />
                                <span>{t('pages.slideRendering')}</span>
                            </div>
                        )}
                        <img
                            key={imageUrl}
                            className="slide-image"
                            src={imageUrl}
                            alt={`${selected.fileName} - Slide ${selectedSlideNo}`}
                            onLoad={() => {
                                setLoadedUrl(imageUrl);
                                setFailedUrl('');
                            }}
                            onError={() => {
                                setFailedUrl(imageUrl);
                                setLoadedUrl('');
                            }}
                        />
                    </div>
                ) : (
                    <div className="slide-viewer-fallback rounded-xl">
                        <AlertCircle size={22} />
                        <span>{t('pages.slideImageFail')}</span>
                    </div>
                )}
            </div>
            {imageError && <p className="slide-viewer-note">{t('pages.slideImageFailHint')}</p>}
        </>
    );
}

const SlideSearchPage = () => {
    const { t } = useTranslation();
    const { isAdmin } = useAuth();
    const toast = useToast();
    const [searchParams, setSearchParams] = useSearchParams();

    const keyword = searchParams.get('q') || '';
    const rawCat = searchParams.get('category') || 'All';
    const categoryFilter = CATEGORIES.some((c) => c.code === rawCat) ? rawCat : 'All';

    const [inputState, setInputState] = useState({ syncedKeyword: keyword, value: keyword });
    const inputValue = inputState.syncedKeyword === keyword ? inputState.value : keyword;
    const setInputValue = useCallback(
        (val) => setInputState({ syncedKeyword: keyword, value: val }),
        [keyword],
    );
    const [results, setResults] = useState([]);
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState({
        page: 1,
        pageSize: SEARCH_PAGE_SIZE,
        totalItems: 0,
        totalPages: 1,
    });
    const [stats, setStats] = useState(null);
    const [note, setNote] = useState(null);
    const [tab, setTab] = useState('all');
    const [selected, setSelected] = useState(null);
    const [activeSlideNo, setActiveSlideNo] = useState(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [reindexing, setReindexing] = useState(false);
    const [notice, setNotice] = useState(null);
    const [recent, setRecent] = useState(loadRecent);

    // Dữ liệu Bản rút gọn Danh mục lỗi lấy trực tiếp từ DB
    const [defectSummary, setDefectSummary] = useState({
        stats: null,
        defects: [],
    });
    const [defectLoading, setDefectLoading] = useState(true);
    const [defectReloadKey, setDefectReloadKey] = useState(0);

    const inputRef = useRef(null);
    const viewerBoxRef = useRef(null);

    // Đồng bộ document.title theo ngôn ngữ hiện tại
    useEffect(() => {
        const prevTitle = document.title;
        document.title = `${t('pages.slideTitle')} | FACTS`;
        return () => {
            document.title = prevTitle;
        };
    }, [t]);

    // Tải Bản rút gọn Danh mục lỗi + thống kê từ DB
    useEffect(() => {
        const controller = new AbortController();
        const loadSummary = async () => {
            setDefectLoading(true);
            try {
                const res = await fetchDefectSummary({ signal: controller.signal });
                const payload = res.data?.data || {};
                setDefectSummary({
                    stats: payload.stats || null,
                    defects: Array.isArray(payload.defects) ? payload.defects : [],
                });
                if (payload.stats) {
                    setStats((prev) => prev || payload.stats);
                }
            } catch (err) {
                if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                console.error('Không thể tải bản rút gọn danh mục lỗi:', err);
            } finally {
                setDefectLoading(false);
            }
        };
        loadSummary();
        return () => controller.abort();
    }, [defectReloadKey]);

    // Mặc định xem ảnh Lazy Slide
    const [viewMode, setViewMode] = useState('image');
    const [loadedUrl, setLoadedUrl] = useState('');
    const [failedUrl, setFailedUrl] = useState('');
    const [pdfQuery, setPdfQuery] = useState(keyword || '');
    const [pdfQueryDebounced, setPdfQueryDebounced] = useState('');
    useEffect(() => {
        const id = setTimeout(() => setPdfQueryDebounced(pdfQuery.trim()), 400);
        return () => clearTimeout(id);
    }, [pdfQuery]);

    const [mediaToken, setMediaToken] = useState('');
    useEffect(() => {
        let active = true;
        const refreshMediaToken = () => {
            requestScopedToken('media')
                .then((tk) => { if (active && tk) setMediaToken(tk); })
                .catch(() => {});
        };
        refreshMediaToken();
        const intervalId = setInterval(refreshMediaToken, 4 * 60 * 1000);
        return () => {
            active = false;
            clearInterval(intervalId);
        };
    }, []);

    const pdfUrl = useMemo(() => pdfUrlOf(selected, mediaToken), [selected, mediaToken]);
    const totalSlides = selected?.totalSlides ? Number(selected.totalSlides) : null;
    const selectedSlideNo = Math.max(1, Number(activeSlideNo) || Number(selected?.slideIndex) || 1);
    const imageUrl = useMemo(
        () => buildSlideImageUrl(selected, selectedSlideNo, mediaToken),
        [selected, selectedSlideNo, mediaToken],
    );

    // Prefetch ngầm trang N-1 và N+1 ngay sau khi trang N hiển thị xong
    useEffect(() => {
        if (viewMode !== 'image' || !selected || !imageUrl || loadedUrl !== imageUrl) return;
        const candidates = [];
        if (selectedSlideNo > 1) candidates.push(selectedSlideNo - 1);
        if (!totalSlides || selectedSlideNo < totalSlides) candidates.push(selectedSlideNo + 1);
        candidates.forEach((n) => {
            const url = buildSlideImageUrl(selected, n, mediaToken);
            if (!url) return;
            const img = new window.Image();
            img.src = url;
        });
    }, [viewMode, selected, imageUrl, loadedUrl, selectedSlideNo, totalSlides, mediaToken]);

    const [pdfMatchState, setPdfMatchState] = useState({ url: '', data: EMPTY_PDF_MATCHES });
    const pdfMatches = pdfMatchState.url === pdfUrl ? pdfMatchState.data : EMPTY_PDF_MATCHES;
    const [pdfActive, setPdfActive] = useState(0);
    const pdfApiRef = useRef(null);
    const pdfStep = (delta) => {
        const total = pdfMatches.total;
        if (!total) return;
        const next = (pdfActive + delta + total) % total;
        setPdfActive(next);
        if (pdfApiRef.current) pdfApiRef.current.goToMatch(next);
    };
    const imageLoading = Boolean(imageUrl) && loadedUrl !== imageUrl && failedUrl !== imageUrl;
    const imageError = Boolean(imageUrl) && failedUrl === imageUrl;

    // Gọi API tìm kiếm slide mỗi khi keyword, categoryFilter hoặc page thay đổi
    useEffect(() => {
        const kw = keyword.trim();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPdfQuery(keyword || '');
        setPdfActive(0);
        setPdfMatchState({ url: '', data: EMPTY_PDF_MATCHES });
        const controller = new AbortController();
        const load = async () => {
            if (!kw) {
                setResults([]);
                setSelected(null);
                setNote(null);
                setError(null);
                return;
            }
            setLoading(true);
            setError(null);
            try {
                const params = { keyword: kw, page, pageSize: SEARCH_PAGE_SIZE };
                if (categoryFilter !== 'All') params.categoryCode = categoryFilter;
                const res = await searchSlides(params, { signal: controller.signal });
                const data = res.data?.data || [];
                const pg = res.data?.pagination || {
                    page,
                    pageSize: SEARCH_PAGE_SIZE,
                    totalItems: data.length,
                    totalPages: 1,
                };
                setResults(data);
                setPagination(pg);
                if (res.data?.stats) setStats(res.data.stats);
                setNote(res.data?.note || null);
                const first = data[0] || null;
                setSelected(first);
                setActiveSlideNo(Math.max(1, Number(first?.slideIndex) || 1));
                setTab('all');
                setLoadedUrl('');
                setFailedUrl('');
                setRecent((prev) => {
                    const next = [kw, ...prev.filter((k) => k !== kw)].slice(0, MAX_RECENT);
                    try {
                        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
                    } catch {
                        /* noop */
                    }
                    return next;
                });
            } catch (err) {
                if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                const status = err.response?.status;
                const msg = err.response?.data?.message || err.message;
                setError(`${t('pages.slideSearchFail')} (${status || 'network'}: ${msg})`);
            } finally {
                setLoading(false);
            }
        };
        load();
        return () => controller.abort();
    }, [keyword, categoryFilter, page, t]);

    const updateQueryParams = useCallback(
        (nextQ, nextCat) => {
            const params = {};
            if (nextQ) params.q = nextQ;
            if (nextCat && nextCat !== 'All') params.category = nextCat;
            setSearchParams(params);
        },
        [setSearchParams],
    );

    const submit = (e) => {
        e.preventDefault();
        const kw = inputValue.trim();
        setSelected(null);
        setPage(1);
        updateQueryParams(kw, categoryFilter);
    };

    const quickSearch = (kw, targetCategory = categoryFilter) => {
        const cleanKw = String(kw || '').trim();
        if (!cleanKw) return;
        setInputValue(cleanKw);
        setSelected(null);
        setPage(1);
        updateQueryParams(cleanKw, targetCategory);
    };

    const handleChangeCategory = (nextCat) => {
        setPage(1);
        updateQueryParams(keyword.trim(), nextCat);
    };

    const backToDefectIndex = () => {
        setInputValue('');
        setSelected(null);
        setPage(1);
        updateQueryParams('', categoryFilter);
    };

    const reindexPollRef = useRef(null);

    const stopReindexPolling = useCallback(() => {
        if (reindexPollRef.current) {
            window.clearInterval(reindexPollRef.current);
            reindexPollRef.current = null;
        }
    }, []);

    const startReindexPolling = useCallback(() => {
        stopReindexPolling();
        reindexPollRef.current = window.setInterval(async () => {
            try {
                const stRes = await fetchReindexStatus();
                const st = stRes.data?.data;
                if (!st) return;
                if (!st.isRunning) {
                    stopReindexPolling();
                    setReindexing(false);
                    if (st.lastError) {
                        toast.error(`Quét chỉ mục gặp lỗi: ${st.lastError}`);
                        setNotice({ type: 'error', text: st.lastError });
                    } else {
                        const doneText = t('pages.slideReindexDone', {
                            total: st.totalFiles || 0,
                            indexed: st.indexedFiles || 0,
                            offline: st.offlineFiles || 0,
                            failed: st.failedFiles || 0,
                        });
                        toast.success(doneText);
                        setNotice({ type: 'ok', text: doneText });
                        setDefectReloadKey((k) => k + 1);
                        if (keyword.trim()) updateQueryParams(keyword.trim(), categoryFilter);
                    }
                }
            } catch {
                // Giữ polling nhẹ nếu lỗi mạng tạm thời
            }
        }, 3000);
    }, [categoryFilter, keyword, stopReindexPolling, t, toast, updateQueryParams]);

    useEffect(() => () => stopReindexPolling(), [stopReindexPolling]);

    const reindex = async () => {
        setReindexing(true);
        setNotice(null);
        try {
            const res = await reindexSlides();
            if (res.status === 202 || res.data?.data?.isRunning) {
                toast.info('Đang quét lại chỉ mục Slide ở tiến trình nền...');
                startReindexPolling();
            } else {
                const s = res.data?.data || {};
                const doneText = t('pages.slideReindexDone', {
                    total: s.total || s.totalFiles || 0,
                    indexed: s.indexed || s.indexedFiles || 0,
                    offline: s.offline || s.offlineFiles || 0,
                    failed: s.failed || s.failedFiles || 0,
                });
                toast.success(doneText);
                setNotice({ type: 'ok', text: doneText });
                setDefectReloadKey((k) => k + 1);
                setReindexing(false);
            }
        } catch (err) {
            if (err?.response?.status === 409) {
                toast.warning(err.response?.data?.message || 'Tiến trình quét chỉ mục đang chạy.');
                startReindexPolling();
            } else {
                const errMsg = err.response?.data?.message || t('pages.slideReindexFail');
                toast.error(errMsg);
                setNotice({ type: 'error', text: errMsg });
                setReindexing(false);
            }
        }
    };

    const slideResults = useMemo(() => results.filter((r) => r.type === 'slide'), [results]);
    const fileResults = useMemo(() => results.filter((r) => r.type !== 'slide'), [results]);
    const visible = tab === 'slides' ? slideResults : tab === 'files' ? fileResults : results;

    const filteredDefects = useMemo(() => {
        if (categoryFilter === 'All') return defectSummary.defects;
        return defectSummary.defects.filter((d) => d.category === categoryFilter);
    }, [defectSummary.defects, categoryFilter]);

    const effectiveStats = stats || defectSummary.stats;
    const hasKeyword = Boolean(keyword.trim());

    const selectItem = (item) => {
        const slideNo = Math.max(1, Number(item.slideIndex) || 1);
        setSelected(item);
        setActiveSlideNo(slideNo);
        setLoadedUrl('');
        setFailedUrl('');
        if (viewMode === 'pdf' && pdfApiRef.current) pdfApiRef.current.goToPage(slideNo);
    };

    const onStepSlide = (delta) => {
        setActiveSlideNo((prev) => {
            const next = Math.max(1, prev + delta);
            return totalSlides ? Math.min(totalSlides, next) : next;
        });
    };

    const goFullscreen = () => {
        const el = viewerBoxRef.current;
        if (!el) return;
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else el.requestFullscreen?.().catch(() => {});
    };

    const clearRecent = () => {
        setRecent([]);
        try {
            localStorage.removeItem(RECENT_KEY);
        } catch {
            /* noop */
        }
    };

    const powerpointUrl = selected?.appUrl || selected?.powerpoint_app_url || '';
    const sharepointUrl = selected?.webUrl || selected?.sharepoint_web_url || '';

    return (
        <div className="min-h-screen bg-[#F8FAFC]">
            <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6">
                {/* Page Header & Search Card */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    {/* Top Row: Title + Indexed Stats Badge + Rebuild Index Button */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3.5">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-[#C8102E]">
                                <Presentation size={20} />
                            </span>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <h1 className="m-0 text-xl font-semibold tracking-tight text-slate-900">
                                        {t('pages.slideTitle')}
                                    </h1>
                                    {effectiveStats && (
                                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                                            <Layers size={12} className="text-slate-500" />
                                            {effectiveStats.indexedSlides} slide · {effectiveStats.indexedFiles}/
                                            {effectiveStats.totalFiles} file
                                        </span>
                                    )}
                                </div>
                                <p className="mt-0.5 mb-0 text-sm text-slate-500">
                                    {t('pages.slideSubtitle')}
                                </p>
                            </div>
                        </div>

                        {isAdmin && (
                            <div className="flex shrink-0 items-center">
                                <button
                                    type="button"
                                    onClick={reindex}
                                    disabled={reindexing}
                                    className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-xs transition-colors duration-150 hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer whitespace-nowrap"
                                >
                                    <RefreshCw size={15} className={reindexing ? 'animate-spin' : ''} />
                                    <span>{reindexing ? t('pages.slideReindexing') : t('pages.slideReindex')}</span>
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Bottom Row: Search Input + Category Filter + Primary Search CTA */}
                    <form
                        onSubmit={submit}
                        className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center"
                    >
                        {/* Search Input */}
                        <div className="relative flex-1 min-w-0">
                            <Search
                                size={15}
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                            />
                            <input
                                id="slide-search-input"
                                ref={inputRef}
                                type="text"
                                value={inputValue}
                                onChange={(e) => setInputValue(e.target.value)}
                                placeholder={t('pages.slidePlaceholder')}
                                className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#C8102E] focus:outline-none focus:ring-2 focus:ring-[#C8102E]/15"
                            />
                            {inputValue && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInputValue('');
                                        if (hasKeyword) backToDefectIndex();
                                        inputRef.current?.focus();
                                    }}
                                    title={t('pages.clearSearch')}
                                    aria-label={t('pages.clearSearch')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        {/* Category Quick Filter Pills */}
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleChangeCategory('All')}
                                className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                    categoryFilter === 'All'
                                        ? 'border-[#C8102E] bg-[#C8102E] text-white shadow-xs'
                                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                }`}
                            >
                                <Layers size={13} />
                                <span>{t('pages.allCategories')}</span>
                            </button>
                            {CATEGORIES.map((cat) => {
                                const active = categoryFilter === cat.code;
                                const style = CATEGORY_STYLES[cat.code];
                                return (
                                    <button
                                        key={cat.code}
                                        type="button"
                                        onClick={() => handleChangeCategory(cat.code)}
                                        className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                            active
                                                ? `${style.pillActive} shadow-xs`
                                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                        }`}
                                    >
                                        <cat.icon size={13} />
                                        <span>{cat.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Search CTA */}
                        <button
                            type="submit"
                            disabled={loading}
                            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md bg-[#C8102E] px-4 text-sm font-medium text-white shadow-xs transition-colors duration-150 hover:bg-[#A50034] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                            <Search size={15} />
                            <span>{loading ? t('pages.slideSearching') : t('pages.slideSearchBtn')}</span>
                        </button>
                    </form>
                </section>

                {notice && (
                    <div
                        className={`mt-4 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
                            notice.type === 'error'
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                    >
                        <span className="min-w-0 flex-1 font-medium">{notice.text}</span>
                        <button
                            type="button"
                            onClick={() => setNotice(null)}
                            aria-label={t('pages.slideClear')}
                            title={t('pages.slideClear')}
                            className="shrink-0 rounded p-1 text-current opacity-65 transition-opacity hover:bg-black/5 hover:opacity-100 cursor-pointer"
                        >
                            <X size={15} />
                        </button>
                    </div>
                )}
                {note && !notice && (
                    <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
                        <span className="min-w-0 flex-1 font-medium">{note}</span>
                        <button
                            type="button"
                            onClick={() => setNote(null)}
                            aria-label={t('pages.slideClear')}
                            title={t('pages.slideClear')}
                            className="shrink-0 rounded p-1 text-amber-700 opacity-70 transition-opacity hover:bg-amber-100 hover:opacity-100 cursor-pointer"
                        >
                            <X size={15} />
                        </button>
                    </div>
                )}

                {/* Main 2-Column Workspace (Equal-height columns on desktop) */}
                <div className="mt-5 grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
                    {/* Left Column: Defect Quick Index OR Search Results */}
                    <section className="flex min-h-[560px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-4 lg:max-h-[calc(100vh-210px)]">
                        <div className="border-b border-slate-100 px-4 py-3.5">
                            <div className="flex items-center justify-between gap-2">
                                {hasKeyword ? (
                                    <>
                                        <div className="flex items-center gap-2 min-w-0">
                                            <FileSearch size={16} className="text-[#C8102E] shrink-0" />
                                            <h2 className="m-0 text-sm font-semibold text-slate-900 truncate tabular-nums">
                                                {loading
                                                    ? t('pages.slideSearching')
                                                    : t('pages.slideFoundCount', { count: visible.length })}
                                            </h2>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={backToDefectIndex}
                                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                                        >
                                            <ArrowLeft size={12} />
                                            <span>{t('pages.slideBackToDefects')}</span>
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-center gap-2 min-w-0">
                                            <Layers size={16} className="text-[#C8102E] shrink-0" />
                                            <h2 className="m-0 text-sm font-semibold text-slate-900 truncate">
                                                {t('pages.slideDefectIndexTitle')}
                                            </h2>
                                        </div>
                                        {!defectLoading && (
                                            <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                                                {filteredDefects.length}
                                            </span>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Result Sub-tabs when searching */}
                            {hasKeyword && !loading && results.length > 0 && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setTab('all')}
                                        className={tab === 'all' ? 'slide-tab active' : 'slide-tab'}
                                    >
                                        {t('pages.slideTabAll')} ({results.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTab('slides')}
                                        className={tab === 'slides' ? 'slide-tab active' : 'slide-tab'}
                                    >
                                        {t('pages.slideTabSlides')} ({slideResults.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTab('files')}
                                        className={tab === 'files' ? 'slide-tab active' : 'slide-tab'}
                                    >
                                        {t('pages.slideTabFiles')} ({fileResults.length})
                                    </button>
                                </div>
                            )}

                            {/* Mini Category Filter when browsing Defect Index */}
                            {!hasKeyword && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => handleChangeCategory('All')}
                                        className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                            categoryFilter === 'All'
                                                ? 'border-[#C8102E] bg-rose-50 text-[#C8102E]'
                                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                        }`}
                                    >
                                        {t('pages.allCategories')}
                                    </button>
                                    {CATEGORIES.map((cat) => {
                                        const active = categoryFilter === cat.code;
                                        const style = CATEGORY_STYLES[cat.code];
                                        return (
                                            <button
                                                key={cat.code}
                                                type="button"
                                                onClick={() => handleChangeCategory(cat.code)}
                                                className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                                    active
                                                        ? style.badge
                                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                                }`}
                                            >
                                                {cat.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="slide-result-scroll flex-1 overflow-y-auto p-3">
                            {loading ? (
                                <div className="flex flex-col gap-3">
                                    {[0, 1, 2, 3].map((i) => (
                                        <ResultSkeleton key={i} />
                                    ))}
                                </div>
                            ) : error ? (
                                <div className="flex flex-col items-center gap-2 rounded-xl border border-red-100 bg-red-50/50 px-4 py-10 text-center">
                                    <AlertCircle size={26} className="text-red-500" />
                                    <p className="text-sm font-medium text-red-700 m-0">{error}</p>
                                </div>
                            ) : !hasKeyword ? (
                                <div className="space-y-3">
                                    {/* Recent Searches — Compact single-line chip strip (only if history exists) */}
                                    {recent.length > 0 && (
                                        <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                    <Clock size={11} />
                                                    {t('pages.slideRecentTitle')}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={clearRecent}
                                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-[#C8102E] cursor-pointer"
                                                >
                                                    <Trash2 size={11} />
                                                    {t('pages.slideClear')}
                                                </button>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {recent.map((rk) => (
                                                    <button
                                                        key={rk}
                                                        type="button"
                                                        onClick={() => quickSearch(rk)}
                                                        className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:border-[#C8102E]/40 hover:bg-rose-50 hover:text-[#C8102E] transition-colors cursor-pointer max-w-full"
                                                    >
                                                        <span className="truncate max-w-[160px]">{rk}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Dynamic Defect Quick Index from Database */}
                                    {defectLoading ? (
                                        <DefectIndexSkeleton />
                                    ) : filteredDefects.length === 0 ? (
                                        <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-10 text-center">
                                            <p className="text-xs font-medium text-slate-500 m-0">
                                                {t('pages.slideDefectEmpty')}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                                            {filteredDefects.map((defect) => {
                                                const catMeta = getCategoryMeta(
                                                    defect.category,
                                                    t('pages.catOther'),
                                                );
                                                return (
                                                    <button
                                                        key={`${defect.category}-${defect.defectName}`}
                                                        type="button"
                                                        onClick={() =>
                                                            quickSearch(
                                                                defect.keyword,
                                                                defect.category !== 'Other'
                                                                    ? defect.category
                                                                    : 'All',
                                                            )
                                                        }
                                                        className="group flex w-full items-center justify-between gap-2.5 bg-white px-3 py-2.5 text-left transition-colors hover:bg-rose-50/50 cursor-pointer"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-2">
                                                                <span
                                                                    className="truncate text-sm font-semibold text-slate-900 group-hover:text-[#C8102E] transition-colors"
                                                                    title={defect.defectName}
                                                                >
                                                                    {defect.defectName}
                                                                </span>
                                                            </div>
                                                            <div className="mt-1 flex items-center gap-2">
                                                                <span
                                                                    className={`inline-flex items-center rounded border px-1.5 py-0.2 text-[11px] font-semibold whitespace-nowrap ${catMeta.badge}`}
                                                                >
                                                                    {catMeta.label}
                                                                </span>
                                                                <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                                                    {t('pages.slideDefectStatsFiles', {
                                                                        count: defect.reportCount,
                                                                    })}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums whitespace-nowrap group-hover:bg-rose-100 group-hover:text-[#C8102E]">
                                                                {t('pages.slideDefectStatsSlides', {
                                                                    count: defect.slideCount,
                                                                })}
                                                            </span>
                                                            <ChevronRight
                                                                size={14}
                                                                className="text-slate-300 group-hover:text-[#C8102E] transition-colors"
                                                            />
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            ) : results.length === 0 ? (
                                <div className="flex flex-col items-center gap-2.5 px-4 py-12 text-center">
                                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                                        <FileSearch size={24} />
                                    </span>
                                    <p className="text-sm font-semibold text-slate-700 m-0">
                                        {t('pages.slideNoResult')}
                                    </p>
                                    <p className="max-w-xs text-xs leading-relaxed text-slate-400 m-0">
                                        {t('pages.slideNoResultHint')}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={backToDefectIndex}
                                        className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                    >
                                        <ArrowLeft size={13} />
                                        <span>{t('pages.slideBackToDefects')}</span>
                                    </button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-2.5">
                                    {visible.map((item, index) => {
                                        const isSelected = selected === item;
                                        const catMeta = item.categoryCode
                                            ? getCategoryMeta(item.categoryCode, t('pages.catOther'))
                                            : null;
                                        return (
                                            <button
                                                key={`${item.type}-${item.fileId}-${item.slideIndex ?? 0}-${index}`}
                                                type="button"
                                                onClick={() => selectItem(item)}
                                                className={`flex w-full items-start gap-3 rounded-lg border p-2.5 text-left transition-all duration-150 cursor-pointer ${
                                                    isSelected
                                                        ? 'border-rose-200 border-l-[3px] border-l-[#C8102E] bg-rose-50/70 shadow-xs'
                                                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                                                }`}
                                            >
                                                <SlideThumb item={item} />
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p
                                                            className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900"
                                                            title={item.fileName}
                                                        >
                                                            {item.fileName}
                                                        </p>
                                                        {item.type === 'slide' ? (
                                                            <span className="shrink-0 rounded-md bg-[#C8102E] px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums whitespace-nowrap">
                                                                Slide #{item.slideIndex}
                                                            </span>
                                                        ) : (
                                                            <span
                                                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap"
                                                                title={t('pages.slideFileBadgeHint')}
                                                            >
                                                                <FileText size={11} />
                                                                {t('pages.slideFileBadge')}
                                                            </span>
                                                        )}
                                                    </div>

                                                    {item.snippet && (
                                                        <p className="mt-1.5 mb-0 line-clamp-2 text-xs leading-relaxed text-slate-600">
                                                            <HighlightedSnippet
                                                                text={item.snippet}
                                                                keyword={keyword}
                                                            />
                                                        </p>
                                                    )}

                                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                        {catMeta && (
                                                            <span
                                                                className={`inline-flex items-center rounded border px-1.5 py-0.2 text-[10px] font-semibold whitespace-nowrap ${catMeta.badge}`}
                                                            >
                                                                {catMeta.label}
                                                            </span>
                                                        )}
                                                        {item.filePath && (
                                                            <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-[11px] text-slate-400">
                                                                <Folder size={11} className="shrink-0" />
                                                                <span className="truncate">
                                                                    {folderOf(item.filePath)}
                                                                </span>
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {hasKeyword && !loading && (pagination.totalPages || 1) > 1 && (
                            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
                                <span className="tabular-nums">
                                    Trang <strong>{pagination.page}</strong> / {pagination.totalPages} (
                                    {pagination.totalItems})
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        disabled={page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                    >
                                        Trước
                                    </button>
                                    <button
                                        type="button"
                                        disabled={page >= (pagination.totalPages || 1)}
                                        onClick={() => setPage((p) => p + 1)}
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                    >
                                        Sau
                                    </button>
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Right Column: Slide Preview & Rich Empty Overview */}
                    <section className="flex min-h-[560px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 bg-white px-4 py-3 sm:px-5">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700">
                                    <MonitorPlay size={17} />
                                </span>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <h2 className="m-0 text-sm font-semibold text-slate-900">
                                            {t('pages.slidePreviewTitle')}
                                        </h2>
                                        {selected && (
                                            <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.2 text-[11px] font-semibold text-[#C8102E] tabular-nums whitespace-nowrap">
                                                Slide #{selectedSlideNo}
                                                {totalSlides ? ` / ${totalSlides}` : ''}
                                            </span>
                                        )}
                                    </div>
                                    <p
                                        className="m-0 truncate text-xs text-slate-500"
                                        title={selected?.fileName || ''}
                                    >
                                        {selected ? selected.fileName : t('pages.slideViewerEmpty')}
                                    </p>
                                </div>
                            </div>

                            <div className="flex flex-wrap shrink-0 items-center gap-2">
                                {sharepointUrl && (
                                    <a
                                        href={sharepointUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50/70 px-2.5 text-xs font-medium text-[#C8102E] transition-colors hover:border-[#C8102E] hover:bg-[#C8102E] hover:text-white whitespace-nowrap"
                                        title={t('pages.openReport')}
                                    >
                                        <ExternalLink size={13} />
                                        <span>SharePoint</span>
                                    </a>
                                )}
                                {powerpointUrl && (
                                    <a
                                        href={powerpointUrl}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap"
                                        title={t('pages.openInAppHint')}
                                    >
                                        <Presentation size={13} />
                                        <span>PowerPoint</span>
                                    </a>
                                )}
                                {selected && pdfUrl && (
                                    <a
                                        href={pdfUrl}
                                        download
                                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap"
                                        title={t('pages.slideDownload')}
                                    >
                                        <Download size={13} />
                                        <span className="hidden sm:inline">{t('pages.slideDownload')}</span>
                                    </a>
                                )}
                                <button
                                    type="button"
                                    onClick={goFullscreen}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                                    title={t('pages.slideFullscreen')}
                                >
                                    <Maximize size={13} />
                                    <span className="hidden sm:inline">{t('pages.slideFullscreen')}</span>
                                </button>
                            </div>
                        </div>

                        <div ref={viewerBoxRef} className="flex flex-1 flex-col bg-[#F8FAFC]">
                            {loading ? (
                                <div className="p-4 sm:p-5">
                                    <div className="animate-pulse">
                                        <div className="flex items-center gap-2">
                                            <div className="h-8 flex-1 rounded-lg bg-slate-200" />
                                            <div className="h-8 w-24 rounded-lg bg-slate-200" />
                                        </div>
                                        <div className="mt-3 h-[460px] rounded-xl bg-slate-200" />
                                    </div>
                                </div>
                            ) : !selected ? (
                                <div className="flex-1" />
                            ) : (
                                <ViewerBody
                                    t={t}
                                    viewMode={viewMode}
                                    setViewMode={setViewMode}
                                    pdfQuery={pdfQuery}
                                    setPdfQuery={setPdfQuery}
                                    setPdfActive={setPdfActive}
                                    pdfMatches={pdfMatches}
                                    pdfActive={pdfActive}
                                    pdfStep={pdfStep}
                                    pdfUrl={pdfUrl}
                                    selectedSlideNo={selectedSlideNo}
                                    totalSlides={totalSlides}
                                    onStepSlide={onStepSlide}
                                    pdfQueryDebounced={pdfQueryDebounced}
                                    setPdfMatchState={setPdfMatchState}
                                    pdfApiRef={pdfApiRef}
                                    imageUrl={imageUrl}
                                    imageLoading={imageLoading}
                                    imageError={imageError}
                                    selected={selected}
                                    setLoadedUrl={setLoadedUrl}
                                    setFailedUrl={setFailedUrl}
                                />
                            )}
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
};

export default SlideSearchPage;
