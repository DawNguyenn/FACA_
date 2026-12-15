import { useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import {
    ArrowRight,
    Building2,
    Calendar,
    CheckCircle2,
    Clock,
    EyeOff,
    Inbox,
    Layers,
    Loader2,
    Mail,
    MessageSquareText,
    RefreshCw,
    Search,
    ShieldCheck,
    Trash2,
    UserCheck,
    X,
    XCircle,
} from 'lucide-react';
import {
    fetchAllRoleRequests,
    reviewRoleRequest,
    deleteRoleRequest,
} from '../../services/roleRequestService';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
import TableSkeleton from '../../components/common/TableSkeleton';
import '../../styles/Operations.css';

function getInitials(name, email) {
    const src = String(name || email || '?').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
}

const AdminRoleRequestsPage = () => {
    const { t } = useTranslation();
    const toast = useToast();

    const [allRequests, setAllRequests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [filter, setFilter] = useState('pending');
    const [search, setSearch] = useState('');

    // Action states
    const [processingId, setProcessingId] = useState(null);
    const [rejectTarget, setRejectTarget] = useState(null);
    const [rejectReason, setRejectReason] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [removingId, setRemovingId] = useState(null);

    useEffect(() => {
        let active = true;
        fetchAllRoleRequests('all')
            .then((res) => {
                if (active) setAllRequests(res.data?.data || []);
            })
            .catch(() => {
                if (!active) return;
                setAllRequests([]);
                toast.error(t('pages.loadFail'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [t]);

    const handleRefresh = async () => {
        setRefreshing(true);
        try {
            const res = await fetchAllRoleRequests('all');
            setAllRequests(res.data?.data || []);
        } catch {
            toast.error(t('pages.loadFail'));
        } finally {
            setRefreshing(false);
        }
    };

    const counts = useMemo(() => {
        let pending = 0;
        let approved = 0;
        let rejected = 0;
        for (const r of allRequests) {
            if (r.status === 'approved') approved += 1;
            else if (r.status === 'rejected') rejected += 1;
            else pending += 1;
        }
        return {
            pending,
            approved,
            rejected,
            all: allRequests.length,
        };
    }, [allRequests]);

    const filteredRequests = useMemo(() => {
        const kw = search.toLowerCase().trim();
        return allRequests.filter((r) => {
            if (filter !== 'all' && r.status !== filter) return false;
            if (!kw) return true;
            return [
                r.full_name,
                r.employee_code,
                r.email,
                r.department,
                r.requested_role,
                r.current_role,
                r.reason,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(kw);
        });
    }, [allRequests, filter, search]);

    const handleApprove = async (id) => {
        setProcessingId(id);
        try {
            const res = await reviewRoleRequest(id, 'approve');
            setAllRequests((prev) =>
                prev.map((r) =>
                    r.request_id === id
                        ? { ...r, status: 'approved', updated_at: new Date().toISOString() }
                        : r
                )
            );
            toast.success(
                res.data?.message ||
                    t('adminRoleRequests.approveSuccess', {
                        defaultValue: 'Đã phê duyệt yêu cầu cấp quyền.',
                    })
            );
            window.dispatchEvent(new Event('user:updated'));
            emitNotificationsRefresh();
        } catch (err) {
            toast.error(err.response?.data?.message || t('pages.loadFail'));
        } finally {
            setProcessingId(null);
        }
    };

    const handleConfirmReject = async () => {
        if (!rejectTarget) return;
        const id = rejectTarget.request_id;
        setProcessingId(id);
        try {
            const trimmedReason = rejectReason.trim();
            const res = await reviewRoleRequest(
                id,
                'reject',
                trimmedReason ? { reason: trimmedReason } : {}
            );
            setAllRequests((prev) =>
                prev.map((r) =>
                    r.request_id === id
                        ? {
                              ...r,
                              status: 'rejected',
                              admin_note: trimmedReason || r.admin_note,
                              updated_at: new Date().toISOString(),
                          }
                        : r
                )
            );
            toast.success(
                res.data?.message ||
                    t('adminRoleRequests.rejectSuccess', {
                        defaultValue: 'Đã từ chối yêu cầu cấp quyền.',
                    })
            );
            setRejectTarget(null);
            setRejectReason('');
            window.dispatchEvent(new Event('user:updated'));
            emitNotificationsRefresh();
        } catch (err) {
            toast.error(err.response?.data?.message || t('pages.loadFail'));
        } finally {
            setProcessingId(null);
        }
    };

    const handleDelete = async (id) => {
        setRemovingId(id);
        try {
            const res = await deleteRoleRequest(id);
            setAllRequests((prev) => prev.filter((r) => r.request_id !== id));
            toast.success(res.data?.message || t('pages.adminDeleteOk'));
            window.dispatchEvent(new Event('user:updated'));
            emitNotificationsRefresh();
        } catch (err) {
            toast.error(err.response?.data?.message || t('pages.loadFail'));
        } finally {
            setRemovingId(null);
            setConfirmDeleteId(null);
        }
    };

    const getStatusMeta = (status) => {
        if (status === 'approved') {
            return {
                label: t('pages.statusApproved'),
                tone: 'success',
            };
        }
        if (status === 'rejected') {
            return {
                label: t('pages.statusRejected'),
                tone: 'danger',
            };
        }
        return {
            label: t('pages.statusPending'),
            tone: 'warning',
        };
    };

    const kpiCards = [
        {
            key: 'pending',
            label: t('pages.statusPending'),
            count: counts.pending,
            icon: Clock,
            tone: 'pending',
        },
        {
            key: 'approved',
            label: t('pages.statusApproved'),
            count: counts.approved,
            icon: CheckCircle2,
            tone: 'approved',
        },
        {
            key: 'rejected',
            label: t('pages.statusRejected'),
            count: counts.rejected,
            icon: XCircle,
            tone: 'rejected',
        },
        {
            key: 'all',
            label: t('adminRoleRequests.kpiTotal', { defaultValue: 'Tổng yêu cầu' }),
            count: counts.all,
            icon: Layers,
            tone: 'total',
        },
    ];

    const filterTabs = [
        { key: 'pending', label: t('pages.statusPending'), count: counts.pending },
        { key: 'approved', label: t('pages.statusApproved'), count: counts.approved },
        { key: 'rejected', label: t('pages.statusRejected'), count: counts.rejected },
        { key: 'all', label: t('pages.allCategories'), count: counts.all },
    ];

    return (
        <section className="arr-page">
            {/* 1. Header Card */}
            <header className="arr-header-card">
                <div className="arr-header-left">
                    <div className="arr-header-icon">
                        <ShieldCheck size={22} strokeWidth={2} />
                    </div>
                    <div className="arr-header-copy">
                        <h1>{t('header.adminRoleRequests')}</h1>
                        <p>
                            {t('adminRoleRequests.description', {
                                defaultValue:
                                    'Xem xét, phê duyệt hoặc từ chối các đề xuất nâng cấp vai trò truy cập hệ thống của nhân sự.',
                            })}
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    className="ops-button arr-refresh-btn"
                    disabled={loading || refreshing}
                    onClick={handleRefresh}
                >
                    <RefreshCw size={15} className={refreshing ? 'ops-spin' : ''} />
                    <span>{t('workspace.refresh', { defaultValue: 'Làm mới' })}</span>
                </button>
            </header>

            {/* 2. 4-Column Clickable KPI Summary Row */}
            <div className="arr-kpi-grid">
                {kpiCards.map((kpi) => {
                    const Icon = kpi.icon;
                    const isActive = filter === kpi.key;
                    return (
                        <button
                            key={kpi.key}
                            type="button"
                            className={`arr-kpi-card arr-kpi-card--${kpi.tone} ${isActive ? 'is-active' : ''}`}
                            onClick={() => setFilter(kpi.key)}
                            aria-pressed={isActive}
                        >
                            <div className="arr-kpi-icon">
                                <Icon size={20} strokeWidth={1.9} />
                            </div>
                            <div className="arr-kpi-copy">
                                <span className="arr-kpi-label">{kpi.label}</span>
                                <strong className="arr-kpi-value ops-tabular">{kpi.count}</strong>
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* 3. Filter Pills & Quick Search Toolbar */}
            <div className="arr-toolbar">
                <div
                    className="arr-tabs"
                    role="tablist"
                    aria-label={t('adminRoleRequests.filterAria', {
                        defaultValue: 'Lọc theo trạng thái yêu cầu',
                    })}
                >
                    {filterTabs.map((tab) => {
                        const isActive = filter === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                className={`arr-tab-pill ${isActive ? 'is-active' : ''}`}
                                onClick={() => setFilter(tab.key)}
                            >
                                <span>{tab.label}</span>
                                <span className="arr-tab-count ops-tabular">({tab.count})</span>
                            </button>
                        );
                    })}
                </div>

                <div className="ops-search arr-search">
                    <Search size={16} className="ops-search-icon" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={t('adminRoleRequests.searchPlaceholder', {
                            defaultValue: 'Tìm theo tên, mã NV, email, phòng ban...',
                        })}
                        aria-label={t('adminRoleRequests.searchAria', {
                            defaultValue: 'Tìm yêu cầu cấp quyền',
                        })}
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
            </div>

            {/* 4. White List Card (Loading / Empty State / Request Cards) */}
            <article className="arr-list-card">
                {loading ? (
                    <TableSkeleton rows={5} cols={4} />
                ) : filteredRequests.length === 0 ? (
                    <div className="arr-empty">
                        <div className="arr-empty-icon">
                            <Inbox size={24} strokeWidth={1.8} />
                        </div>
                        <h2>
                            {search.trim()
                                ? t('adminRoleRequests.emptySearchTitle', {
                                      defaultValue: 'Không tìm thấy yêu cầu phù hợp',
                                  })
                                : t('adminRoleRequests.emptyTitle', {
                                      defaultValue: 'Chưa có yêu cầu nào trong danh mục này',
                                  })}
                        </h2>
                        <p>
                            {search.trim()
                                ? t('adminRoleRequests.emptySearchDesc', {
                                      defaultValue:
                                          'Thử đổi từ khóa tìm kiếm hoặc chuyển sang tab Tất cả để xem toàn bộ yêu cầu.',
                                  })
                                : t('adminRoleRequests.emptyDesc', {
                                      defaultValue:
                                          'Các đề xuất nâng cấp vai trò mới từ nhân sự sẽ hiển thị ngay tại đây để bạn xét duyệt.',
                                  })}
                        </p>
                        {(filter !== 'all' || search.trim()) && (
                            <button
                                type="button"
                                className="ops-button ops-button--brand-soft"
                                onClick={() => {
                                    setFilter('all');
                                    setSearch('');
                                }}
                            >
                                <span>
                                    {t('adminRoleRequests.viewAllBtn', {
                                        defaultValue: 'Xem tất cả yêu cầu',
                                    })}
                                </span>
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="arr-cards">
                        {filteredRequests.map((r) => {
                            const statusMeta = getStatusMeta(r.status);
                            const isBusy = processingId === r.request_id;
                            const isRemoving = removingId === r.request_id;

                            return (
                                <div key={r.request_id} className="arr-card">
                                    {/* Top Row: Requester Profile + Status */}
                                    <div className="arr-card-top">
                                        <div className="arr-requester">
                                            <div className="arr-avatar" aria-hidden="true">
                                                {getInitials(r.full_name, r.email)}
                                            </div>
                                            <div className="arr-requester-info">
                                                <div className="arr-requester-name-row">
                                                    <strong>{r.full_name}</strong>
                                                    {r.employee_code && (
                                                        <span className="arr-emp-badge ops-tabular">
                                                            {r.employee_code}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="arr-requester-meta">
                                                    <span className="arr-meta-piece">
                                                        <Mail size={12} />
                                                        <span>{r.email}</span>
                                                    </span>
                                                    {r.department && (
                                                        <span className="arr-meta-piece">
                                                            <Building2 size={12} />
                                                            <span>{r.department}</span>
                                                        </span>
                                                    )}
                                                    {r.created_at && (
                                                        <span className="arr-meta-piece ops-tabular">
                                                            <Calendar size={12} />
                                                            <span>{r.created_at}</span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="arr-card-status-group">
                                            {Number(r.hidden_by_user) === 1 && (
                                                <span className="arr-hidden-pill">
                                                    <EyeOff size={12} />
                                                    <span>{t('pages.hiddenByUser')}</span>
                                                </span>
                                            )}
                                            <span
                                                className={`ops-status-pill ops-status-pill--${statusMeta.tone}`}
                                            >
                                                <span className="ops-status-dot" aria-hidden="true" />
                                                <span>{statusMeta.label}</span>
                                            </span>
                                        </div>
                                    </div>

                                    {/* Middle Row: Visual Role Transition */}
                                    <div className="arr-role-flow">
                                        <span className="arr-role-flow-label">
                                            {t('adminRoleRequests.roleChangeLabel', {
                                                defaultValue: 'Chuyển đổi vai trò:',
                                            })}
                                        </span>
                                        <div className="arr-role-badges">
                                            <span className="arr-role-pill arr-role-pill--current">
                                                {r.current_role ||
                                                    t('adminRoleRequests.currentRoleFallback', {
                                                        defaultValue: 'Vai trò hiện tại',
                                                    })}
                                            </span>
                                            <ArrowRight
                                                size={14}
                                                className="arr-role-arrow"
                                                aria-hidden="true"
                                            />
                                            <span className="arr-role-pill arr-role-pill--requested">
                                                {r.requested_role}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Reason Callout Box */}
                                    {r.reason && (
                                        <div className="arr-reason-box">
                                            <div className="arr-reason-label">
                                                <MessageSquareText size={13} />
                                                <span>
                                                    {t('adminRoleRequests.reasonLabel', {
                                                        defaultValue: 'Lý do đề xuất',
                                                    })}
                                                </span>
                                            </div>
                                            <p className="arr-reason-text">{r.reason}</p>
                                        </div>
                                    )}

                                    {/* Processed Metadata (Reviewer / Feedback Note if present) */}
                                    {r.status !== 'pending' &&
                                        (r.reviewer_name || r.updated_at || r.admin_note) && (
                                            <div className="arr-review-meta">
                                                {r.reviewer_name && (
                                                    <span>
                                                        <UserCheck size={13} />
                                                        {t('adminRoleRequests.reviewedBy', {
                                                            name: r.reviewer_name,
                                                            defaultValue: 'Người duyệt: {{name}}',
                                                        })}
                                                    </span>
                                                )}
                                                {r.updated_at && (
                                                    <span className="ops-tabular">
                                                        <Clock size={13} />
                                                        {r.updated_at}
                                                    </span>
                                                )}
                                                {r.admin_note && (
                                                    <span className="arr-review-note">
                                                        {t('adminRoleRequests.feedbackNote', {
                                                            note: r.admin_note,
                                                            defaultValue: 'Phản hồi: {{note}}',
                                                        })}
                                                    </span>
                                                )}
                                            </div>
                                        )}

                                    {/* Footer Row: Approve / Reject & Permanent Delete */}
                                    <div className="arr-card-actions">
                                        <div className="arr-decision-btns">
                                            {r.status === 'pending' && (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="arr-btn-approve"
                                                        disabled={isBusy || isRemoving}
                                                        onClick={() => handleApprove(r.request_id)}
                                                    >
                                                        {isBusy ? (
                                                            <Loader2 size={15} className="ops-spin" />
                                                        ) : (
                                                            <CheckCircle2 size={15} />
                                                        )}
                                                        <span>
                                                            {t('adminRoleRequests.approveBtn', {
                                                                defaultValue: 'Phê duyệt',
                                                            })}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="arr-btn-reject"
                                                        disabled={isBusy || isRemoving}
                                                        onClick={() => {
                                                            setRejectTarget(r);
                                                            setRejectReason('');
                                                        }}
                                                    >
                                                        <XCircle size={15} />
                                                        <span>
                                                            {t('adminRoleRequests.rejectBtn', {
                                                                defaultValue: 'Từ chối',
                                                            })}
                                                        </span>
                                                    </button>
                                                </>
                                            )}
                                        </div>

                                        {/* 2-step permanent delete for Admin */}
                                        {confirmDeleteId === r.request_id ? (
                                            <div className="arr-delete-confirm">
                                                <button
                                                    type="button"
                                                    className="arr-btn-delete is-confirm"
                                                    disabled={isRemoving}
                                                    onClick={() => handleDelete(r.request_id)}
                                                >
                                                    {isRemoving ? (
                                                        <Loader2 size={14} className="ops-spin" />
                                                    ) : (
                                                        <Trash2 size={14} />
                                                    )}
                                                    <span>{t('pages.adminDeleteConfirm')}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="arr-btn-cancel-sm"
                                                    disabled={isRemoving}
                                                    onClick={() => setConfirmDeleteId(null)}
                                                    title={t('common.cancel')}
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                className="arr-btn-delete"
                                                disabled={removingId !== null || isBusy}
                                                onClick={() => setConfirmDeleteId(r.request_id)}
                                            >
                                                <Trash2 size={14} />
                                                <span>{t('pages.adminDeleteRequest')}</span>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </article>

            {/* Reject Reason Modal */}
            <Modal
                open={Boolean(rejectTarget)}
                title={t('adminRoleRequests.rejectModalTitle', {
                    defaultValue: 'Từ chối yêu cầu cấp quyền',
                })}
                okText={t('adminRoleRequests.rejectModalOk', {
                    defaultValue: 'Xác nhận từ chối',
                })}
                cancelText={t('common.cancel')}
                okButtonProps={{
                    danger: true,
                    style: { backgroundColor: '#C8102E', borderColor: '#C8102E' },
                }}
                confirmLoading={
                    Boolean(rejectTarget) && processingId === rejectTarget.request_id
                }
                onCancel={() => {
                    if (processingId) return;
                    setRejectTarget(null);
                    setRejectReason('');
                }}
                onOk={handleConfirmReject}
            >
                {rejectTarget && (
                    <div className="arr-reject-modal-body">
                        <p>
                            {t('adminRoleRequests.rejectModalDesc', {
                                name: rejectTarget.full_name,
                                role: rejectTarget.requested_role,
                                defaultValue:
                                    'Bạn đang từ chối yêu cầu chuyển sang vai trò {{role}} của {{name}}.',
                            })}
                        </p>
                        <label className="arr-reject-field">
                            <span>
                                {t('adminRoleRequests.rejectReasonLabel', {
                                    defaultValue: 'Lý do từ chối (tùy chọn)',
                                })}
                            </span>
                            <textarea
                                rows={3}
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                placeholder={t('adminRoleRequests.rejectReasonPlaceholder', {
                                    defaultValue:
                                        'Nhập lý do để gửi thông báo rõ ràng cho nhân sự...',
                                })}
                            />
                        </label>
                    </div>
                )}
            </Modal>
        </section>
    );
};

export default AdminRoleRequestsPage;
