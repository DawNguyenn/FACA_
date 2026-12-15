import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    Calendar,
    ChevronRight,
    Clock,
    Inbox,
    Megaphone,
    Pin,
    Settings2,
    User,
    X,
} from 'lucide-react';
import {
    ANNOUNCEMENTS_UPDATED_EVENT,
    fetchAnnouncementDetail,
    fetchHomeAnnouncements,
} from '../../services/announcementService';
import { isAdmin } from '../../services/authUtils';
import { parseVnDate } from '../../utils/vnDateTime';
import HomeCompactPagination from './HomeCompactPagination';

const ANNOUNCEMENT_PAGE_SIZE = 4;

const CATEGORIES = [
    { value: 'ALL', labelKey: 'announcements.catAll' },
    { value: 'Quy định', labelKey: 'announcements.catPolicy' },
    { value: 'Hệ thống', labelKey: 'announcements.catSystem' },
    { value: 'Bảo trì', labelKey: 'announcements.catMaintenance' },
    { value: 'Chung', labelKey: 'announcements.catGeneral' },
];

const LOCALE_MAP = {
    vi: 'vi-VN',
    en: 'en-US',
    ko: 'ko-KR',
};

const pad2 = (n) => String(n).padStart(2, '0');

const formatDateTimeVn = (raw) => {
    if (!raw) return '—';
    const d = parseVnDate(raw);
    if (!d) return '—';
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatLiveClock = (date, lang) => {
    const locale = LOCALE_MAP[lang] || 'vi-VN';
    let weekday = '';
    try {
        weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date);
    } catch {
        // fallback rỗng nếu locale không hỗ trợ
    }
    const dateStr = `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
    const timeStr = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
    return { weekday, dateStr, timeStr };
};

const getPriorityMeta = (priority, t) => {
    const upper = String(priority || 'NORMAL').toUpperCase();
    if (upper === 'URGENT') {
        return { label: t('announcements.priorityUrgent'), tone: 'urgent', elevated: true };
    }
    if (upper === 'HIGH') {
        return { label: t('announcements.priorityHigh'), tone: 'high', elevated: true };
    }
    return { label: t('announcements.priorityNormal'), tone: 'normal', elevated: false };
};

/**
 * LiveClockBadge — Đồng hồ thời gian thực tế hiện tại, cập nhật mỗi 1000ms.
 */
function LiveClockBadge({ language }) {
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const timer = window.setInterval(() => {
            setNow(new Date());
        }, 1000);
        return () => window.clearInterval(timer);
    }, []);

    const { weekday, dateStr, timeStr } = formatLiveClock(now, language);

    return (
        <div className="home-news-clock" aria-live="off">
            <Clock size={14} strokeWidth={1.9} className="home-news-clock-icon" />
            <span className="home-news-clock-date">
                {weekday ? `${weekday}, ` : ''}
                <span className="home-ops-tabular">{dateStr}</span>
            </span>
            <span className="home-news-clock-sep" aria-hidden="true">·</span>
            <span className="home-news-clock-time home-ops-tabular">{timeStr}</span>
        </div>
    );
}

/**
 * HomeAnnouncementsSection — Khối Thông báo nội bộ kiểu báo điện tử (4 tin / trang):
 * - Bài đầu tiên ở Trang 1 hiển thị nổi bật 3 tầng.
 * - Các bài sau (bài 2-4 Trang 1 và toàn bộ Trang 2+) hiển thị dạng dòng tin rút gọn 1 hàng.
 */
export default function HomeAnnouncementsSection({ user, t, language }) {
    const [category, setCategory] = useState('ALL');
    const [page, setPage] = useState(1);
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [refreshTick, setRefreshTick] = useState(0);

    const [activeArticle, setActiveArticle] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const adminUser = isAdmin(user);

    // Tự động làm mới khi Admin vừa cập nhật thông báo hoặc khi quay lại tab Trang chủ
    useEffect(() => {
        const onAdminUpdate = () => {
            setPage(1);
            setRefreshTick((n) => n + 1);
        };
        const onFocusRefresh = () => setRefreshTick((n) => n + 1);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') onFocusRefresh();
        };
        window.addEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onAdminUpdate);
        window.addEventListener('focus', onFocusRefresh);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onAdminUpdate);
            window.removeEventListener('focus', onFocusRefresh);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const load = async () => {
            setLoading(true);
            try {
                const params = { page, limit: ANNOUNCEMENT_PAGE_SIZE };
                if (category !== 'ALL') params.category = category;
                const res = await fetchHomeAnnouncements(params, { signal: controller.signal });
                const payload = res.data || {};
                const list = Array.isArray(payload.items)
                    ? payload.items
                    : Array.isArray(payload.data)
                      ? payload.data
                      : [];
                const totalCount =
                    typeof payload.total === 'number' ? payload.total : list.length;

                // Nếu backend cũ trả toàn bộ mảng không phân trang, cắt client-side an toàn
                if (typeof payload.total !== 'number' && list.length > ANNOUNCEMENT_PAGE_SIZE) {
                    const startIdx = (page - 1) * ANNOUNCEMENT_PAGE_SIZE;
                    setItems(list.slice(startIdx, startIdx + ANNOUNCEMENT_PAGE_SIZE));
                    setTotal(list.length);
                } else {
                    setItems(list);
                    setTotal(totalCount);
                }
            } catch (err) {
                if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
                    console.error('[HomeAnnouncements] Lỗi tải thông báo:', err);
                    setItems([]);
                    setTotal(0);
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };
        load();
        return () => controller.abort();
    }, [category, page, refreshTick]);

    // Đóng modal bằng phím Escape
    useEffect(() => {
        if (!activeArticle) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setActiveArticle(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeArticle]);

    const handleChangeCategory = (nextCategory) => {
        setCategory(nextCategory);
        setPage(1);
    };

    const handleOpenArticle = async (item) => {
        setActiveArticle(item);
        setDetailLoading(true);
        try {
            const res = await fetchAnnouncementDetail(item.Id);
            if (res.data?.data) {
                setActiveArticle(res.data.data);
            }
        } catch (err) {
            console.error('[HomeAnnouncements] Lỗi tải chi tiết thông báo:', err);
        } finally {
            setDetailLoading(false);
        }
    };

    return (
        <section className="home-news-section" aria-label={t('announcements.sectionTitle')}>
            <div className="home-news-card">
                {/* ====== Header: Tiêu đề + Bộ lọc Category bên trái | Đồng hồ thực tế bên phải ====== */}
                <div className="home-news-header">
                    <div className="home-news-header-left">
                        <div className="home-news-title-row">
                            <span className="home-news-title-icon">
                                <Megaphone size={16} strokeWidth={2} />
                            </span>
                            <h2 className="home-news-title">{t('announcements.sectionTitle')}</h2>
                            {adminUser && (
                                <Link
                                    to="/admin/announcements"
                                    className="home-news-manage-link"
                                    title={t('announcements.adminTitle')}
                                >
                                    <Settings2 size={13} />
                                    <span>{t('announcements.manageLink')}</span>
                                </Link>
                            )}
                        </div>

                        <div className="home-news-filters" role="tablist">
                            {CATEGORIES.map((cat) => {
                                const isActive = category === cat.value;
                                return (
                                    <button
                                        key={cat.value}
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        onClick={() => handleChangeCategory(cat.value)}
                                        className={`home-news-filter-btn caret-transparent select-none ${isActive ? 'is-active' : ''}`}
                                    >
                                        {t(cat.labelKey)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <LiveClockBadge language={language} />
                </div>

                {/* ====== Danh sách bảng tin kiểu báo điện tử ====== */}
                <div className="home-news-body">
                    {loading ? (
                        <div className="home-news-list">
                            <div className="home-news-item home-news-item--featured home-news-item--skeleton">
                                <div className="home-news-sk-meta">
                                    <span className="home-ops-skeleton" style={{ width: '74px' }} />
                                    <span className="home-ops-skeleton" style={{ width: '64px' }} />
                                </div>
                                <span
                                    className="home-ops-skeleton"
                                    style={{ width: '68%', height: '16px', marginTop: '8px' }}
                                />
                                <span
                                    className="home-ops-skeleton"
                                    style={{ width: '92%', marginTop: '6px' }}
                                />
                            </div>
                            {Array.from({ length: 3 }).map((_, idx) => (
                                <div key={`news-sk-compact-${idx}`} className="home-news-compact-row home-news-item--skeleton">
                                    <span className="home-ops-skeleton" style={{ width: '72%', height: '14px' }} />
                                </div>
                            ))}
                        </div>
                    ) : items.length === 0 ? (
                        <div className="home-news-empty">
                            <Inbox size={26} strokeWidth={1.5} />
                            <div className="home-news-empty-title">{t('announcements.emptyTitle')}</div>
                            <div className="home-news-empty-desc">{t('announcements.emptyDesc')}</div>
                        </div>
                    ) : (
                        <div className="home-news-list">
                            {items.map((item, idx) => {
                                const priorityMeta = getPriorityMeta(item.Priority, t);
                                const isPinned = Boolean(item.IsPinned);
                                const isFeatured = page === 1 && idx === 0;
                                const timeDisplay = formatDateTimeVn(item.PublishedAt || item.CreatedAt);

                                if (isFeatured) {
                                    const summaryText =
                                        (item.Summary && item.Summary.trim()) ||
                                        String(item.Content || '').replace(/\s+/g, ' ').trim();

                                    return (
                                        <article
                                            key={item.Id}
                                            className="home-news-item home-news-item--featured is-pinned"
                                            onClick={() => handleOpenArticle(item)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    handleOpenArticle(item);
                                                }
                                            }}
                                            role="button"
                                            tabIndex={0}
                                        >
                                            <div className="home-news-item-main">
                                                <div className="home-news-badges">
                                                    {isPinned && (
                                                        <span className="home-news-pin-badge">
                                                            <Pin size={11} strokeWidth={2.2} />
                                                            <span>{t('announcements.pinned')}</span>
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`home-news-priority home-news-priority--${priorityMeta.tone}`}
                                                    >
                                                        {priorityMeta.label}
                                                    </span>
                                                    <span className="home-news-cat-badge">
                                                        {item.Category || t('announcements.catGeneral')}
                                                    </span>
                                                </div>

                                                <h3 className="home-news-headline home-news-headline--featured">
                                                    {item.Title}
                                                </h3>

                                                {summaryText && (
                                                    <p className="home-news-summary">{summaryText}</p>
                                                )}

                                                <div className="home-news-meta">
                                                    <span className="home-news-meta-item home-ops-tabular">
                                                        <Calendar size={12} />
                                                        <span>{timeDisplay}</span>
                                                    </span>
                                                    {item.CreatedBy && (
                                                        <span className="home-news-meta-item">
                                                            <User size={12} />
                                                            <span>{item.CreatedBy}</span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <span className="home-news-read-cta" aria-hidden="true">
                                                <span>{t('announcements.readMore')}</span>
                                                <ChevronRight size={15} />
                                            </span>
                                        </article>
                                    );
                                }

                                // Dòng tin rút gọn 1 hàng (Compact Headline Row)
                                return (
                                    <article
                                        key={item.Id}
                                        className={`home-news-compact-row ${isPinned ? 'is-pinned' : ''}`}
                                        onClick={() => handleOpenArticle(item)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleOpenArticle(item);
                                            }
                                        }}
                                        role="button"
                                        tabIndex={0}
                                    >
                                        <div className="home-news-compact-left">
                                            {isPinned && (
                                                <span
                                                    className="home-news-compact-pin"
                                                    title={t('announcements.pinned')}
                                                    aria-label={t('announcements.pinned')}
                                                >
                                                    <Pin size={12} strokeWidth={2.2} />
                                                </span>
                                            )}
                                            {priorityMeta.elevated && (
                                                <span
                                                    className={`home-news-priority home-news-priority--${priorityMeta.tone}`}
                                                >
                                                    {priorityMeta.label}
                                                </span>
                                            )}
                                            <span className="home-news-cat-badge">
                                                {item.Category || t('announcements.catGeneral')}
                                            </span>
                                            <h3
                                                className="home-news-compact-title"
                                                title={item.Title}
                                            >
                                                {item.Title}
                                            </h3>
                                        </div>

                                        <div className="home-news-compact-right">
                                            <span className="home-news-compact-time home-ops-tabular">
                                                {timeDisplay}
                                            </span>
                                            <ChevronRight
                                                size={14}
                                                className="home-news-compact-arrow"
                                                aria-hidden="true"
                                            />
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* ====== Thanh phân trang gọn (4 tin / trang) ====== */}
                {!loading && total > 0 && (
                    <HomeCompactPagination
                        page={page}
                        pageSize={ANNOUNCEMENT_PAGE_SIZE}
                        total={total}
                        onPageChange={setPage}
                        summaryLabel={({ start, end, total: count }) =>
                            t('home.paginationShowingNews', { start, end, total: count })
                        }
                    />
                )}
            </div>

            {/* ====== Modal đọc chi tiết bài thông báo ====== */}
            {activeArticle && (
                <div
                    className="home-news-modal-backdrop"
                    onClick={() => setActiveArticle(null)}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="announcement-modal-title"
                >
                    <div
                        className="home-news-modal"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="home-news-modal-header">
                            <div className="home-news-modal-head-copy">
                                <div className="home-news-badges">
                                    {Boolean(activeArticle.IsPinned) && (
                                        <span className="home-news-pin-badge">
                                            <Pin size={11} strokeWidth={2.2} />
                                            <span>{t('announcements.pinned')}</span>
                                        </span>
                                    )}
                                    <span
                                        className={`home-news-priority home-news-priority--${getPriorityMeta(activeArticle.Priority, t).tone}`}
                                    >
                                        {getPriorityMeta(activeArticle.Priority, t).label}
                                    </span>
                                    <span className="home-news-cat-badge">
                                        {activeArticle.Category || t('announcements.catGeneral')}
                                    </span>
                                </div>
                                <h2 id="announcement-modal-title" className="home-news-modal-title">
                                    {activeArticle.Title}
                                </h2>
                                <div className="home-news-meta">
                                    <span className="home-news-meta-item home-ops-tabular">
                                        <Calendar size={12} />
                                        <span>
                                            {formatDateTimeVn(activeArticle.PublishedAt || activeArticle.CreatedAt)}
                                        </span>
                                    </span>
                                    {activeArticle.CreatedBy && (
                                        <span className="home-news-meta-item">
                                            <User size={12} />
                                            <span>
                                                {t('announcements.publishedBy')}: {activeArticle.CreatedBy}
                                            </span>
                                        </span>
                                    )}
                                    {activeArticle.ExpiresAt && (
                                        <span className="home-news-meta-item home-ops-tabular">
                                            <Clock size={12} />
                                            <span>
                                                {t('announcements.expiresAt')}:{' '}
                                                {formatDateTimeVn(activeArticle.ExpiresAt)}
                                            </span>
                                        </span>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                className="home-news-modal-close"
                                onClick={() => setActiveArticle(null)}
                                aria-label={t('announcements.close')}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="home-news-modal-body">
                            {detailLoading && !activeArticle.Content ? (
                                <div className="home-news-modal-sk">
                                    <span className="home-ops-skeleton" style={{ width: '95%' }} />
                                    <span className="home-ops-skeleton" style={{ width: '88%' }} />
                                    <span className="home-ops-skeleton" style={{ width: '72%' }} />
                                </div>
                            ) : (
                                <div className="home-news-modal-content">
                                    {activeArticle.Content || activeArticle.Summary}
                                </div>
                            )}
                        </div>

                        <div className="home-news-modal-footer">
                            <button
                                type="button"
                                className="home-news-modal-btn"
                                onClick={() => setActiveArticle(null)}
                            >
                                {t('announcements.close')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}
