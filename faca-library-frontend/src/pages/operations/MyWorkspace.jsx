import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    ArrowUpRight,
    Calendar,
    CheckCircle2,
    Clock,
    FlaskConical,
    Inbox,
    Layers,
    Search,
    User,
    X,
} from 'lucide-react';
import { useOperations } from '../../hooks/useOperations';
import OperationsPage from '../../components/layout/OperationsPage';

const CATEGORY_QUEUES = {
    npi: ['pm', 'warehouse', 'mine'],
    picking: ['picking', 'requested'],
    fa: ['fa'],
};

function queueToCategory(queue) {
    if (!queue) return 'all';
    if (CATEGORY_QUEUES.npi.includes(queue)) return 'npi';
    if (CATEGORY_QUEUES.picking.includes(queue)) return 'picking';
    if (CATEGORY_QUEUES.fa.includes(queue)) return 'fa';
    return 'all';
}

function getTaskPath(task) {
    const filter = '?q=' + encodeURIComponent(task.title || '');
    if (task.queue === 'pm') return '/npi/pm-confirm' + filter;
    if (task.queue === 'warehouse') return '/npi/warehouse-confirm' + filter;
    if (task.queue === 'mine') return '/warehouse/stocktake?id=' + task.id;
    if (task.queue === 'picking') {
        return (task.title?.startsWith('LO-') ? '/leftover-picking-manager' : '/lab-picking-manager') + filter;
    }
    if (task.queue === 'fa' && task.code) return '/samples?code=' + encodeURIComponent(task.code);
    return task.queue === 'fa' ? '/lab-view' : '/samples?code=' + encodeURIComponent(task.title || '');
}

function getLaneIndex(task) {
    if (task.minutesLeft != null && task.minutesLeft < 0) return 0;
    if (task.minutesLeft != null && task.minutesLeft <= 1440) return 1;
    return ['requested', 'mine'].includes(task.queue) ? 3 : 2;
}

function formatDeadline(minutes, t) {
    if (minutes == null) {
        return {
            text: t('workspace.noDeadline', { defaultValue: 'Chưa có hạn' }),
            tone: 'neutral',
        };
    }
    const hours = Math.max(1, Math.ceil(Math.abs(minutes) / 60));
    const unit =
        hours > 48
            ? t('workspace.daysUnit', { count: Math.ceil(hours / 24), defaultValue: '{{count}} ngày' })
            : t('workspace.hoursUnit', { count: hours, defaultValue: '{{count}} giờ' });

    if (minutes < 0) {
        return {
            text: t('workspace.overdueBy', { duration: unit, defaultValue: 'Quá hạn {{duration}}' }),
            tone: 'danger',
        };
    }
    if (minutes <= 1440) {
        return {
            text: t('workspace.remainingBy', { duration: unit, defaultValue: 'Còn {{duration}}' }),
            tone: 'warning',
        };
    }
    return {
        text: t('workspace.remainingBy', { duration: unit, defaultValue: 'Còn {{duration}}' }),
        tone: 'neutral',
    };
}

function getQueueLabel(task, t) {
    switch (task.queue) {
        case 'pm':
            return t('workspace.queuePm', { defaultValue: 'PM duyệt' });
        case 'warehouse':
            return t('workspace.queueWarehouse', { defaultValue: 'Kho cấp phát' });
        case 'mine':
            return t('workspace.queueMine', { defaultValue: 'NPI của tôi' });
        case 'picking':
            return task.title?.startsWith('LO-')
                ? t('workspace.queuePickingLeftover', { defaultValue: 'Nhặt mẫu LeftOver' })
                : t('workspace.queuePickingLab', { defaultValue: 'Nhặt mẫu Lab' });
        case 'requested':
            return t('workspace.queueRequested', { defaultValue: 'Mẫu đã yêu cầu' });
        case 'fa':
            return t('workspace.queueFa', { defaultValue: 'Hồ sơ FA' });
        default:
            return task.queue || '—';
    }
}

function getStageMeta(stage, t) {
    const raw = String(stage || '').trim();
    const key = raw.toUpperCase().replace(/[\s-]+/g, '_');

    switch (key) {
        case 'PENDING_WAREHOUSE':
            return {
                label: t('workspace.stagePendingWarehouse', { defaultValue: 'Chờ kho cấp phát' }),
                tone: 'info',
            };
        case 'PENDING_PM':
            return {
                label: t('workspace.stagePendingPm', { defaultValue: 'Chờ PM duyệt' }),
                tone: 'warning',
            };
        case 'PENDING':
        case 'WAITING':
            return {
                label: t('workspace.stagePending', { defaultValue: 'Chờ xử lý' }),
                tone: 'warning',
            };
        case 'IN_PROGRESS':
        case 'PROCESSING':
        case 'ANALYZING':
            return {
                label: t('workspace.stageInProgress', { defaultValue: 'Đang xử lý' }),
                tone: 'info',
            };
        case 'APPROVED':
            return {
                label: t('workspace.stageApproved', { defaultValue: 'Đã duyệt' }),
                tone: 'success',
            };
        case 'COMPLETED':
        case 'DONE':
        case 'CLOSED':
            return {
                label: t('workspace.stageCompleted', { defaultValue: 'Hoàn tất' }),
                tone: 'success',
            };
        case 'REJECTED':
        case 'CANCELLED':
            return {
                label: t('workspace.stageRejected', { defaultValue: 'Từ chối' }),
                tone: 'danger',
            };
        case 'OPEN':
        case '':
            return {
                label: t('workspace.stageOpen', { defaultValue: 'Đang mở' }),
                tone: 'info',
            };
        default:
            return { label: raw, tone: 'neutral' };
    }
}

function formatShortDate(raw) {
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
}

export default function MyWorkspace() {
    const { t } = useTranslation();
    const query = useOperations('workspace');
    const [searchParams, setSearchParams] = useSearchParams();
    const [search, setSearch] = useState('');

    const queueParam = searchParams.get('queue') || '';
    const categoryParam = searchParams.get('category') || (queueParam ? queueToCategory(queueParam) : 'all');
    const filterParam = searchParams.get('filter') || '';
    const laneParam = searchParams.get('lane');

    const activeLaneFilter =
        laneParam !== null && laneParam !== ''
            ? Number(laneParam)
            : filterParam === 'overdue'
              ? 0
              : null;

    const tasks = query.data || [];

    const setCategory = (nextCat) => {
        const next = new URLSearchParams(searchParams);
        next.delete('queue');
        if (nextCat && nextCat !== 'all') next.set('category', nextCat);
        else next.delete('category');
        setSearchParams(next, { replace: true });
    };

    const setLaneFilter = (laneIdx) => {
        const next = new URLSearchParams(searchParams);
        next.delete('filter');
        if (laneIdx === null || activeLaneFilter === laneIdx) {
            next.delete('lane');
        } else {
            next.set('lane', String(laneIdx));
        }
        setSearchParams(next, { replace: true });
    };

    const clearAllFilters = () => {
        setSearch('');
        setSearchParams({}, { replace: true });
    };

    const searchLower = search.toLowerCase().trim();
    const searchMatched = tasks.filter((task) => {
        if (!searchLower) return true;
        const stageLabel = getStageMeta(task.stage, t).label;
        const queueLabel = getQueueLabel(task, t);
        return [task.title, task.detail, task.code, task.stage, stageLabel, queueLabel]
            .join(' ')
            .toLowerCase()
            .includes(searchLower);
    });

    const categoryMatched = searchMatched.filter((task) => {
        if (categoryParam !== 'all') {
            const allowed = CATEGORY_QUEUES[categoryParam] || [];
            if (!allowed.includes(task.queue)) return false;
        }
        if (filterParam === 'pending' && ['requested', 'mine'].includes(task.queue)) {
            return false;
        }
        return true;
    });

    const laneCounts = [0, 1, 2, 3].map(
        (idx) => categoryMatched.filter((task) => getLaneIndex(task) === idx).length
    );

    const visibleTasks =
        activeLaneFilter != null
            ? categoryMatched.filter((task) => getLaneIndex(task) === activeLaneFilter)
            : categoryMatched;

    const categoryCounts = {
        all: searchMatched.length,
        npi: searchMatched.filter((task) => CATEGORY_QUEUES.npi.includes(task.queue)).length,
        picking: searchMatched.filter((task) => CATEGORY_QUEUES.picking.includes(task.queue)).length,
        fa: searchMatched.filter((task) => CATEGORY_QUEUES.fa.includes(task.queue)).length,
    };

    const categoryTabs = [
        { key: 'all', label: t('workspace.catAll', { defaultValue: 'Tất cả' }), count: categoryCounts.all },
        { key: 'npi', label: t('workspace.catNpi', { defaultValue: 'Phiếu NPI' }), count: categoryCounts.npi },
        { key: 'picking', label: t('workspace.catPicking', { defaultValue: 'Nhặt mẫu' }), count: categoryCounts.picking },
        { key: 'fa', label: t('workspace.catFa', { defaultValue: 'Hồ sơ FA' }), count: categoryCounts.fa },
    ];

    const lanes = [
        {
            idx: 0,
            key: 'overdue',
            label: t('workspace.laneOverdue', { defaultValue: 'Quá hạn' }),
        },
        {
            idx: 1,
            key: 'soon',
            label: t('workspace.laneWithin24h', { defaultValue: 'Trong 24 giờ' }),
        },
        {
            idx: 2,
            key: 'action',
            label: t('workspace.laneAction', { defaultValue: 'Cần xử lý' }),
        },
        {
            idx: 3,
            key: 'tracking',
            label: t('workspace.laneTracking', { defaultValue: 'Đang theo dõi' }),
        },
    ];

    const hasActiveFilters =
        categoryParam !== 'all' || activeLaneFilter != null || Boolean(filterParam) || Boolean(searchLower);

    return (
        <OperationsPage
            title={t('workspace.title', { defaultValue: 'Việc của tôi' })}
            description={t('workspace.description', {
                defaultValue:
                    'Phiếu đang mở và mẫu FA được giao. Hạn NPI tính từ lúc tạo phiếu, hạn nhặt mẫu tính theo ngày yêu cầu.',
            })}
            query={query}
            headerExtra={
                <div className="ops-stat-pills" role="group" aria-label={t('workspace.statsAria', { defaultValue: 'Thống kê nhanh' })}>
                    <button
                        type="button"
                        className={`ops-stat-pill ops-stat-pill--total ${activeLaneFilter === null ? 'is-active' : ''}`}
                        onClick={() => setLaneFilter(null)}
                    >
                        <span>{t('workspace.statTotal', { defaultValue: 'Tổng việc' })}</span>
                        <strong className="ops-tabular">{categoryMatched.length}</strong>
                    </button>
                    {lanes.map((lane) => (
                        <button
                            key={lane.key}
                            type="button"
                            className={`ops-stat-pill ops-stat-pill--lane-${lane.idx} ${activeLaneFilter === lane.idx ? 'is-active' : ''}`}
                            onClick={() => setLaneFilter(lane.idx)}
                        >
                            <span className="ops-stat-dot" aria-hidden="true" />
                            <span>{lane.label}</span>
                            <strong className="ops-tabular">{laneCounts[lane.idx]}</strong>
                        </button>
                    ))}
                </div>
            }
            toolbar={
                <div className="ops-search">
                    <Search size={16} className="ops-search-icon" />
                    <input
                        aria-label={t('workspace.searchAria', { defaultValue: 'Tìm công việc' })}
                        placeholder={t('workspace.searchPlaceholder', {
                            defaultValue: 'Mã phiếu, mẫu, người yêu cầu...',
                        })}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    {search && (
                        <button
                            type="button"
                            className="ops-search-clear"
                            aria-label={t('workspace.clearSearch', { defaultValue: 'Xóa tìm kiếm' })}
                            onClick={() => setSearch('')}
                        >
                            <X size={13} />
                        </button>
                    )}
                </div>
            }
            subbar={
                <div className="ops-filter-bar">
                    <div className="ops-segmented" role="tablist" aria-label={t('workspace.categoryAria', { defaultValue: 'Lọc theo loại công việc' })}>
                        {categoryTabs.map((tab) => {
                            const isActive = categoryParam === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={isActive}
                                    className={`ops-seg-pill ${isActive ? 'is-active' : ''}`}
                                    onClick={() => setCategory(tab.key)}
                                >
                                    <span>{tab.label}</span>
                                    <span className="ops-seg-count ops-tabular">{tab.count}</span>
                                </button>
                            );
                        })}
                    </div>
                    {hasActiveFilters && (
                        <button type="button" className="ops-reset-link" onClick={clearAllFilters}>
                            <X size={13} />
                            <span>{t('workspace.clearFilters', { defaultValue: 'Xóa bộ lọc' })}</span>
                        </button>
                    )}
                </div>
            }
        >
            <div className="ops-board">
                {lanes.map((lane) => {
                    const items = visibleTasks
                        .filter((task) => getLaneIndex(task) === lane.idx)
                        .sort((a, b) => (a.minutesLeft ?? Infinity) - (b.minutesLeft ?? Infinity));
                    const isDimmed = activeLaneFilter != null && activeLaneFilter !== lane.idx;

                    return (
                        <section
                            className={`ops-lane lane-${lane.idx} ${isDimmed ? 'is-dimmed' : ''}`}
                            key={lane.key}
                        >
                            <header className="ops-lane-header">
                                <h2>
                                    <span className="ops-lane-dot" aria-hidden="true" />
                                    <span className="ops-lane-title">{lane.label}</span>
                                </h2>
                                <span className="ops-lane-count ops-tabular">{items.length}</span>
                            </header>

                            <div className="ops-lane-body">
                                {!items.length ? (
                                    <div className="ops-lane-empty">
                                        {lane.idx === 0 ? (
                                            <CheckCircle2 size={24} strokeWidth={1.6} />
                                        ) : (
                                            <Inbox size={24} strokeWidth={1.6} />
                                        )}
                                        <span>
                                            {t('workspace.emptyLane', {
                                                defaultValue: 'Không có công việc',
                                            })}
                                        </span>
                                    </div>
                                ) : (
                                    items.map((task) => {
                                        const stageMeta = getStageMeta(task.stage, t);
                                        const deadline = formatDeadline(task.minutesLeft, t);
                                        const queueLabel = getQueueLabel(task, t);
                                        const primaryCode = task.code || task.title || '#' + task.id;
                                        const secondaryMeta =
                                            task.queue === 'fa' && task.code && task.title
                                                ? task.title
                                                : formatShortDate(task.due || task.created);

                                        return (
                                            <Link
                                                key={`${task.queue}-${task.id}`}
                                                to={getTaskPath(task)}
                                                className="ops-task"
                                            >
                                                <div className="ops-task-top">
                                                    <span className="ops-task-type">{queueLabel}</span>
                                                    <ArrowUpRight size={15} className="ops-task-ext" />
                                                </div>

                                                <div className="ops-task-body">
                                                    <strong className="ops-task-code ops-tabular">
                                                        {primaryCode}
                                                    </strong>

                                                    {(task.detail || task.title) && (
                                                        <p className="ops-task-detail">
                                                            {task.queue === 'fa' ? (
                                                                <FlaskConical size={13} className="ops-task-meta-icon" />
                                                            ) : (
                                                                <User size={13} className="ops-task-meta-icon" />
                                                            )}
                                                            <span>{task.detail || task.title}</span>
                                                        </p>
                                                    )}

                                                    {secondaryMeta && (
                                                        <div className="ops-task-submeta">
                                                            {task.queue === 'fa' ? (
                                                                <Layers size={12} />
                                                            ) : (
                                                                <Calendar size={12} />
                                                            )}
                                                            <span className="ops-tabular">{secondaryMeta}</span>
                                                        </div>
                                                    )}
                                                </div>

                                                <footer className="ops-task-footer">
                                                    <span className={`ops-status-pill ops-status-pill--${stageMeta.tone}`}>
                                                        <span className="ops-status-dot" aria-hidden="true" />
                                                        <span>{stageMeta.label}</span>
                                                    </span>
                                                    <span className={`ops-deadline-pill ops-deadline-pill--${deadline.tone} ops-tabular`}>
                                                        <Clock size={11} />
                                                        <span>{deadline.text}</span>
                                                    </span>
                                                </footer>
                                            </Link>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    );
                })}
            </div>
        </OperationsPage>
    );
}
