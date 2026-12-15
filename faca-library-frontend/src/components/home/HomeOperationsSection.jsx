import { Link } from 'react-router-dom';
import {
    AlertTriangle,
    ArrowRight,
    Bell,
    CheckCircle2,
    Clock,
    ExternalLink,
    FileText,
    HelpCircle,
    History,
    Image as ImageIcon,
    Inbox,
    Layers,
} from 'lucide-react';
import {
    canApproveMaterialRequestUser,
    canEditWarehouseUser,
    isAdminUser,
} from '../../services/authUtils';
import HomeCompactPagination from './HomeCompactPagination';

const ACTIVITY_PAGE_SIZE = 15;

const formatShortDate = (raw) => {
    if (!raw) return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return '—';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
};

const getNpiStatusMeta = (status, t) => {
    switch (String(status || '').toUpperCase()) {
        case 'PENDING_PM':
            return { label: t('home.statusPendingPm'), tone: 'warning' };
        case 'PENDING_WAREHOUSE':
            return { label: t('home.statusPendingWh'), tone: 'info' };
        case 'COMPLETED':
            return { label: t('home.statusCompleted'), tone: 'success' };
        case 'REJECTED':
            return { label: t('home.statusRejected'), tone: 'danger' };
        default:
            return { label: status || '—', tone: 'neutral' };
    }
};

/**
 * HomeOperationsSection — Khu vực vận hành 2 cột (8/4 trên desktop):
 * - Cột trái: Bảng "Hoạt động & Yêu cầu gần đây" (Tabs: Cần xử lý / Yêu cầu của tôi / Báo cáo FACA mới nhất).
 * - Cột phải: Cảnh báo hệ thống (Low-stock / SLA) + Lối tắt & Thông báo nội bộ.
 */
export default function HomeOperationsSection({
    user,
    t,
    loading,
    pendingRequests = [],
    myRequests = [],
    latestReports = [],
    notices = [],
    counts = {},
    workspaceTasks = [],
    navigation,
}) {
    const { activeTab, setActiveTab, page, setPage } = navigation;

    const handleTabChange = (nextTab) => {
        setActiveTab(nextTab);
        setPage(1);
    };

    const canPm = canApproveMaterialRequestUser(user);
    const canWh = canEditWarehouseUser(user);
    const adminUser = isAdminUser(user);

    const pendingRoute = canPm
        ? '/npi/pm-confirm'
        : canWh
          ? '/npi/warehouse-confirm'
          : '/warehouse/stocktake';

    const viewAllRoute =
        activeTab === 'faca'
            ? '/issues/reports'
            : activeTab === 'pending'
              ? pendingRoute
              : '/work';

    const viewAllLabel =
        activeTab === 'mine'
            ? t('home.opsViewAllWork', { defaultValue: 'Xem tất cả trong Việc của tôi' })
            : t('home.opsViewAll');

    const overdueTasksCount = workspaceTasks.filter(
        (task) => task.minutesLeft != null && task.minutesLeft < 0
    ).length;
    const npiWorkspaceTasks = workspaceTasks.filter((task) =>
        ['mine', 'pm', 'warehouse'].includes(task.queue)
    );
    const pickingWorkspaceTasks = workspaceTasks.filter((task) =>
        ['requested', 'picking'].includes(task.queue)
    );
    const faWorkspaceTasks = workspaceTasks.filter((task) => task.queue === 'fa');

    const myWorkspaceSummary = [
        ...(overdueTasksCount > 0
            ? [
                  {
                      key: 'overdue',
                      label: t('home.workSummaryOverdue', { defaultValue: 'Quá hạn' }),
                      count: overdueTasksCount,
                      to: '/work?filter=overdue',
                      tone: 'danger',
                  },
              ]
            : []),
        ...(npiWorkspaceTasks.length > 0
            ? [
                  {
                      key: 'npi',
                      label: t('home.workSummaryNpi', { defaultValue: 'Phiếu NPI' }),
                      count: npiWorkspaceTasks.length,
                      to: `/work?queue=${npiWorkspaceTasks.some((x) => x.queue === 'mine') ? 'mine' : npiWorkspaceTasks[0].queue}`,
                      tone: 'neutral',
                  },
              ]
            : []),
        ...(pickingWorkspaceTasks.length > 0
            ? [
                  {
                      key: 'picking',
                      label: t('home.workSummaryPicking', { defaultValue: 'Nhặt mẫu' }),
                      count: pickingWorkspaceTasks.length,
                      to: `/work?queue=${pickingWorkspaceTasks[0].queue}`,
                      tone: 'neutral',
                  },
              ]
            : []),
        ...(faWorkspaceTasks.length > 0
            ? [
                  {
                      key: 'fa',
                      label: t('home.workSummaryFa', { defaultValue: 'Hồ sơ FA' }),
                      count: faWorkspaceTasks.length,
                      to: '/work?queue=fa',
                      tone: 'neutral',
                  },
              ]
            : []),
    ];

    const tabs = [
        { key: 'pending', label: t('home.tabPending'), count: counts.pendingTotal ?? pendingRequests.length },
        { key: 'mine', label: t('home.tabMyRequests'), count: counts.mineTotal ?? myRequests.length },
        { key: 'faca', label: t('home.tabLatestFaca'), count: counts.reportsTotal ?? latestReports.length },
    ];

    const paginatedList =
        activeTab === 'faca'
            ? latestReports
            : activeTab === 'pending'
              ? pendingRequests
              : myRequests;
    const totalItems = (activeTab === 'mine' ? counts.mineTotal :
        activeTab === 'pending' ? counts.pendingTotal : counts.reportsTotal) ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalItems / ACTIVITY_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const renderTableRows = () => {
        if (loading) {
            return Array.from({ length: 6 }).map((_, idx) => (
                <tr key={`sk-${idx}`} className="home-ops-tr">
                    <td><span className="home-ops-skeleton" style={{ width: '78%' }} /></td>
                    <td><span className="home-ops-skeleton" style={{ width: '68px' }} /></td>
                    <td><span className="home-ops-skeleton" style={{ width: '88px' }} /></td>
                    <td><span className="home-ops-skeleton" style={{ width: '72px' }} /></td>
                    <td className="home-ops-td-right"><span className="home-ops-skeleton" style={{ width: '40px', marginLeft: 'auto' }} /></td>
                </tr>
            ));
        }

        if (activeTab === 'faca') {
            if (paginatedList.length === 0) {
                return (
                    <tr>
                        <td colSpan={5} className="home-ops-empty">
                            <Inbox size={20} strokeWidth={1.6} />
                            <span>{t('home.emptyFaca')}</span>
                        </td>
                    </tr>
                );
            }
            return paginatedList.map((rep) => {
                const title = rep.title || rep.file_name || rep.fileName || 'FACA Report';
                const href = rep.sharepoint_web_url || rep.web_url || null;
                const updated = rep.last_modified || rep.updated_at || rep.created_at;
                return (
                    <tr key={rep.id || rep.report_id || title} className="home-ops-tr">
                        <td>
                            <div className="home-ops-cell-main" title={title}>
                                <FileText size={14} strokeWidth={1.8} className="home-ops-row-icon" />
                                <span className="home-ops-code home-ops-tabular home-ops-truncate">{title}</span>
                            </div>
                        </td>
                        <td>
                            <span className="home-ops-module-pill">
                                {rep.category_code || t('home.moduleFaca')}
                            </span>
                        </td>
                        <td>
                            <span className="home-ops-badge home-ops-badge--success">
                                {t('home.statusSynced')}
                            </span>
                        </td>
                        <td className="home-ops-tabular home-ops-muted">
                            {formatShortDate(updated)}
                        </td>
                        <td className="home-ops-td-right">
                            {href ? (
                                <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="home-ops-action-link"
                                >
                                    <span>{t('home.actionView')}</span>
                                    <ExternalLink size={12} />
                                </a>
                            ) : (
                                <Link to="/issues/reports" className="home-ops-action-link">
                                    <span>{t('home.actionView')}</span>
                                    <ArrowRight size={12} />
                                </Link>
                            )}
                        </td>
                    </tr>
                );
            });
        }

        if (paginatedList.length === 0) {
            return (
                <tr>
                    <td colSpan={5} className="home-ops-empty">
                        <Inbox size={20} strokeWidth={1.6} />
                        <span>
                            {activeTab === 'pending' ? t('home.emptyPending') : t('home.emptyMyRequests')}
                        </span>
                    </td>
                </tr>
            );
        }

        return paginatedList.map((req) => {
            const st = getNpiStatusMeta(req.Status, t);
            const firstLine = Array.isArray(req.lines) && req.lines.length > 0 ? req.lines[0] : null;
            const subtitle = firstLine?.MaterialDescription || req.RequesterName || '';
            const targetRoute =
                activeTab === 'pending' && req.Status === 'PENDING_PM' && canPm
                    ? '/npi/pm-confirm'
                    : activeTab === 'pending' && req.Status === 'PENDING_WAREHOUSE' && canWh
                      ? '/npi/warehouse-confirm'
                      : '/warehouse/stocktake?id=' + req.RequestID;

            return (
                <tr key={req.RequestID || req.DocNo} className="home-ops-tr">
                    <td>
                        <div className="home-ops-cell-stack">
                            <span className="home-ops-code home-ops-tabular" title={req.DocNo}>
                                {req.DocNo || `#${req.RequestID}`}
                                {Boolean(req.IsOverdue) && (
                                    <Link
                                        to="/work?filter=overdue"
                                        className="home-ops-overdue-pill"
                                        title={t('home.alertSlaTitle')}
                                    >
                                        {t('home.overdue48h', { defaultValue: 'Quá 48h' })}
                                    </Link>
                                )}
                            </span>
                            {subtitle && (
                                <span className="home-ops-sub home-ops-truncate" title={subtitle}>
                                    {subtitle}
                                </span>
                            )}
                        </div>
                    </td>
                    <td>
                        <span className="home-ops-module-pill">{t('home.moduleNpi')}</span>
                    </td>
                    <td>
                        <span className={`home-ops-badge home-ops-badge--${st.tone}`}>
                            {st.label}
                        </span>
                    </td>
                    <td className="home-ops-tabular home-ops-muted">
                        {formatShortDate(req.UpdatedAt || req.CreatedAt || req.RequestDate)}
                    </td>
                    <td className="home-ops-td-right">
                        <Link to={targetRoute} className="home-ops-action-link">
                            <span>{t('home.actionView')}</span>
                            <ArrowRight size={12} />
                        </Link>
                    </td>
                </tr>
            );
        });
    };

    const hasLowStock = (counts.lowStock || 0) > 0;
    const hasOverdue = (counts.overdueSla || 0) > 0;
    const hasPending = (counts.pendingTotal || 0) > 0;
    const hasAnyAlert = hasLowStock || hasOverdue || hasPending;

    const shortcuts = [
        { to: '/mbom-management', icon: Layers, label: t('home.shortcutMbom') },
        { to: '/warehouse/transactions', icon: History, label: t('home.shortcutTransactions') },
        { to: '/help', icon: HelpCircle, label: t('home.shortcutHelp') },
        ...(adminUser
            ? [{ to: '/admin/banners', icon: ImageIcon, label: t('home.shortcutBanners') }]
            : []),
    ];

    return (
        <section className="home-ops-grid" aria-label={t('home.opsTitle')}>
            {/* ====== CỘT TRÁI (~66%): Bảng Hoạt động & Yêu cầu gần đây ====== */}
            <div className="home-ops-card">
                <div className="home-ops-card-header">
                    <div className="home-ops-header-top">
                        <h2 className="home-ops-title">{t('home.opsTitle')}</h2>
                        <Link to={viewAllRoute} className="home-ops-view-all">
                            <span>{viewAllLabel}</span>
                            <ArrowRight size={14} />
                        </Link>
                    </div>

                    <div className="home-ops-tabs" role="tablist">
                        {tabs.map((tab) => {
                            const active = activeTab === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => handleTabChange(tab.key)}
                                    className={`home-ops-tab caret-transparent select-none ${active ? 'is-active' : ''}`}
                                >
                                    <span className="home-ops-truncate">{tab.label}</span>
                                    {!loading && (
                                        <span className="home-ops-tab-count home-ops-tabular">
                                            {tab.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {activeTab === 'mine' && myWorkspaceSummary.length > 0 && (
                        <div className="home-ops-work-summary">
                            {myWorkspaceSummary.map((item) => (
                                <Link
                                    key={item.key}
                                    to={item.to}
                                    className={`home-ops-summary-chip home-ops-summary-chip--${item.tone}`}
                                >
                                    <span>{item.label}</span>
                                    <strong className="home-ops-tabular">{item.count}</strong>
                                    <ArrowRight size={12} />
                                </Link>
                            ))}
                        </div>
                    )}
                </div>

                <div className="home-ops-table-wrap">
                    <table className="home-ops-table">
                        <thead>
                            <tr>
                                <th style={{ width: '42%' }}>{t('home.colCodeTitle')}</th>
                                <th style={{ width: '14%' }}>{t('home.colModule')}</th>
                                <th style={{ width: '18%' }}>{t('home.colStatus')}</th>
                                <th style={{ width: '16%' }}>{t('home.colUpdated')}</th>
                                <th className="home-ops-th-right" style={{ width: '10%' }}>
                                    {t('home.colAction')}
                                </th>
                            </tr>
                        </thead>
                        <tbody>{renderTableRows()}</tbody>
                    </table>
                </div>

                {!loading && totalItems > 0 && (
                    <HomeCompactPagination
                        page={safePage}
                        pageSize={ACTIVITY_PAGE_SIZE}
                        total={totalItems}
                        onPageChange={setPage}
                        summaryLabel={({ start, end, total: count }) =>
                            t('home.paginationShowing', { start, end, total: count })
                        }
                    />
                )}
            </div>

            {/* ====== CỘT PHẢI (~34%): Cảnh báo & Lối tắt nhanh (bám dính khi cuộn trên desktop) ====== */}
            <div className="home-ops-side lg:sticky lg:top-20 self-start">
                {/* Khối 1: Cảnh báo hệ thống */}
                <div className="home-ops-card home-ops-side-card">
                    <div className="home-ops-side-header">
                        <h3 className="home-ops-side-title">{t('home.alertsTitle')}</h3>
                    </div>

                    <div className="home-alerts-list">
                        {hasOverdue && (
                            <Link to="/work?filter=overdue" className="home-alert-item home-alert-item--danger">
                                <Clock size={16} className="home-alert-icon" />
                                <div className="home-alert-body">
                                    <div className="home-alert-heading">{t('home.alertSlaTitle')}</div>
                                    <div className="home-alert-desc home-ops-tabular">
                                        {t('home.alertSlaDesc', { count: counts.overdueSla })}
                                    </div>
                                </div>
                                <ArrowRight size={14} className="home-alert-arrow" />
                            </Link>
                        )}

                        {hasLowStock && (
                            <Link to="/warehouse/inventory-lots?lowStock=1" className="home-alert-item home-alert-item--warning">
                                <AlertTriangle size={16} className="home-alert-icon" />
                                <div className="home-alert-body">
                                    <div className="home-alert-heading">{t('home.alertLowStockTitle')}</div>
                                    <div className="home-alert-desc home-ops-tabular">
                                        {t('home.alertLowStockDesc', { count: counts.lowStock })}
                                    </div>
                                </div>
                                <ArrowRight size={14} className="home-alert-arrow" />
                            </Link>
                        )}

                        {!hasOverdue && hasPending && (
                            <Link to="/work?filter=pending" className="home-alert-item home-alert-item--warning">
                                <Clock size={16} className="home-alert-icon" />
                                <div className="home-alert-body">
                                    <div className="home-alert-heading">{t('home.alertPendingTitle')}</div>
                                    <div className="home-alert-desc home-ops-tabular">
                                        {t('home.alertPendingDesc', { count: counts.pendingTotal })}
                                    </div>
                                </div>
                                <ArrowRight size={14} className="home-alert-arrow" />
                            </Link>
                        )}

                        {!hasAnyAlert && counts.lowStock != null && counts.pendingTotal != null && (
                            <div className="home-alert-item home-alert-item--ok">
                                <CheckCircle2 size={16} className="home-alert-icon" />
                                <div className="home-alert-body">
                                    <div className="home-alert-heading">{t('home.alertAllClearTitle')}</div>
                                    <div className="home-alert-desc">{t('home.alertAllClearDesc')}</div>
                                </div>
                            </div>
                        )}
                    </div>

                    {activeTab === 'mine' && myWorkspaceSummary.length > 0 && (
                        <div className="home-ops-work-summary">
                            {myWorkspaceSummary.map((item) => (
                                <Link
                                    key={item.key}
                                    to={item.to}
                                    className={`home-ops-summary-chip home-ops-summary-chip--${item.tone}`}
                                >
                                    <span>{item.label}</span>
                                    <strong className="home-ops-tabular">{item.count}</strong>
                                    <ArrowRight size={12} />
                                </Link>
                            ))}
                        </div>
                    )}
                </div>

                {/* Khối 2: Lối tắt & Thông báo nội bộ */}
                <div className="home-ops-card home-ops-side-card">
                    <div className="home-ops-side-header">
                        <h3 className="home-ops-side-title">{t('home.shortcutsTitle')}</h3>
                    </div>

                    <div className="home-shortcuts-grid">
                        {shortcuts.map((item) => {
                            const Icon = item.icon;
                            return (
                                <Link key={item.to} to={item.to} className="home-shortcut-pill" title={item.label}>
                                    <Icon size={14} strokeWidth={1.8} />
                                    <span className="home-ops-truncate">{item.label}</span>
                                </Link>
                            );
                        })}
                    </div>

                    <ul className="home-notices-list">
                        {notices.length > 0 ? (
                            notices.map((n, i) => (
                                <li key={n.id || n.NotificationID || i} className="home-notice-item">
                                    <Bell size={13} className="home-notice-icon" />
                                    <span className="home-notice-text" title={n.message || n.Message || n.title || n.Title}>
                                        {n.message || n.Message || n.title || n.Title}
                                    </span>
                                </li>
                            ))
                        ) : (
                            <>
                                <li className="home-notice-item">
                                    <Bell size={13} className="home-notice-icon" />
                                    <span className="home-notice-text">{t('home.noticeFallback1')}</span>
                                </li>
                                <li className="home-notice-item">
                                    <Bell size={13} className="home-notice-icon" />
                                    <span className="home-notice-text">{t('home.noticeFallback2')}</span>
                                </li>
                            </>
                        )}
                    </ul>
                </div>
            </div>
        </section>
    );
}
