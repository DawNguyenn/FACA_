import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertTriangle,
    Bell,
    CheckCheck,
    CheckCircle2,
    XCircle,
    Clock,
    Inbox,
    Trash2,
    Shield,
    ShieldCheck,
    ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { API_URL } from '../../services/apiClient';
import { requestScopedToken } from '../../services/authService';
import {
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteReadNotifications,
    deleteNotification,
    NOTIFICATIONS_REFRESH_EVENT,
} from '../../services/notificationService';

const FALLBACK_POLL_INTERVAL_MS = 30_000;

function formatRelativeTime(isoOrDate) {
    if (!isoOrDate) return '';
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return 'Vừa xong';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} phút trước`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} giờ trước`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay} ngày trước`;
    return d.toLocaleDateString('vi-VN');
}

function getTypeStyle(type = '') {
    const t = String(type).toUpperCase();
    if (t === 'LOW_STOCK_ALERT') {
        return {
            Icon: AlertTriangle,
            color: '#B45309',
            bg: '#FEF3C7',
        };
    }
    if (t === 'SLA_OVERDUE_REMINDER') {
        return {
            Icon: Clock,
            color: '#C2410C',
            bg: '#FFEDD5',
        };
    }
    if (t.startsWith('PERMISSION_')) {
        if (t.includes('REJECTED')) {
            return {
                Icon: ShieldAlert,
                color: '#C8102E',
                bg: '#FEE2E2',
            };
        }
        if (t.includes('APPROVED')) {
            return {
                Icon: ShieldCheck,
                color: '#15803D',
                bg: '#DCFCE7',
            };
        }
        return {
            Icon: Shield,
            color: '#4F46E5',
            bg: '#E0E7FF',
        };
    }
    if (t.includes('REJECTED')) {
        return {
            Icon: XCircle,
            color: '#C8102E',
            bg: '#FEE2E2',
        };
    }
    if (t.includes('APPROVED')) {
        return {
            Icon: CheckCircle2,
            color: '#15803D',
            bg: '#DCFCE7',
        };
    }
    return {
        Icon: Clock,
        color: '#1D4ED8',
        bg: '#DBEAFE',
    };
}

function resolveNotificationTarget(item, { canApproveMaterialRequest, canEditWarehouse }) {
    const type = String(item?.Type || '').toUpperCase();
    const refType = String(item?.ReferenceType || '').toUpperCase();
    const titleLower = String(item?.Title || '').toLowerCase();

    if (refType === 'INVENTORY' || type === 'LOW_STOCK_ALERT') {
        return '/warehouse/inventory-lots';
    }

    if (type === 'SLA_OVERDUE_REMINDER') {
        if (String(item?.ReferenceId || '').startsWith('NPI-PM-SLA-')) return '/npi/pm-confirm';
        if (String(item?.ReferenceId || '').startsWith('NPI-WH-SLA-')) return '/npi/warehouse-confirm';
        if (String(item?.ReferenceId || '').startsWith('LAB-SLA-')) return '/lab-picking-manager';
    }

    if (refType === 'PERMISSION_REQUEST' || type.startsWith('PERMISSION_')) {
        if (type === 'PERMISSION_REQUEST_NEW') {
            return '/admin/role-requests';
        }
        return '/profile';
    }

    if (refType === 'MATERIAL_REQUEST' || type.startsWith('MATERIAL_')) {
        if (type === 'MATERIAL_REQUEST_NEW' && canApproveMaterialRequest) {
            return '/npi/pm-confirm';
        }
        if (type === 'MATERIAL_PM_APPROVED' && canEditWarehouse && titleLower.includes('chờ kho')) {
            return '/npi/warehouse-confirm';
        }
        const refId = item?.ReferenceId ? encodeURIComponent(String(item.ReferenceId)) : '';
        return refId ? `/warehouse/stocktake?id=${refId}` : '/warehouse/stocktake';
    }

    if (refType === 'LAB_PICKING' || type.startsWith('LAB_')) {
        if (type === 'LAB_PICKING_NEW' && canEditWarehouse) {
            return '/lab-picking-manager';
        }
        return '/warehouse/transactions';
    }

    return '/';
}

export default function NotificationBell() {
    const navigate = useNavigate();
    const toast = useToast();
    const { user, canApproveMaterialRequest, canEditWarehouse } = useAuth();
    const [open, setOpen] = useState(false);
    const [filter, setFilter] = useState('all'); // 'all' | 'unread'
    const [items, setItems] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [readCount, setReadCount] = useState(0);
    const [loading, setLoading] = useState(false);
    const [confirmDeleteRead, setConfirmDeleteRead] = useState(false);
    const [deletingBulk, setDeletingBulk] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [hoveredId, setHoveredId] = useState(null);
    const [hoverBulkBtn, setHoverBulkBtn] = useState(false);
    const [hoverDeleteId, setHoverDeleteId] = useState(null);
    const containerRef = useRef(null);

    const loadNotifications = useCallback(async ({ silent = true } = {}) => {
        if (!user) return;
        if (!silent) setLoading(true);
        try {
            const res = await fetchNotifications({
                page: 1,
                pageSize: 20,
                unreadOnly: filter === 'unread',
            });
            if (res.data?.success) {
                const list = Array.isArray(res.data.data) ? res.data.data : [];
                const nextUnread = Number(res.data.unreadCount || 0);
                const nextRead =
                    res.data.readCount !== undefined
                        ? Number(res.data.readCount || 0)
                        : list.filter((n) => n.IsRead).length;
                setItems(list);
                setUnreadCount(nextUnread);
                setReadCount(nextRead);
            }
        } catch {
            // Bỏ qua lỗi mạng tạm thời trong polling nền
        } finally {
            if (!silent) setLoading(false);
        }
    }, [user, filter]);

    const sseConnectedRef = useRef(false);

    // Tải lần đầu + kết nối Server-Sent Events (SSE) real-time (< 1s) + fallback polling 30s khi mất kết nối SSE
    useEffect(() => {
        if (!user) return undefined;
        const initialLoad = window.setTimeout(() => loadNotifications({ silent: false }), 0);

        let eventSource = null;
        let reconnectTimer = null;
        let retryCount = 0;
        let cancelled = false;
        const MAX_SSE_RETRIES = 6;
        const canUseSse = typeof window !== 'undefined' && typeof window.EventSource === 'function';

        const closeEventSource = () => {
            if (eventSource) {
                eventSource.close();
                eventSource = null;
            }
            sseConnectedRef.current = false;
        };

        const scheduleReconnect = () => {
            if (cancelled || !canUseSse || retryCount >= MAX_SSE_RETRIES) return;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            const delayMs = Math.min(30_000, 2000 * (2 ** retryCount));
            retryCount += 1;
            reconnectTimer = window.setTimeout(() => {
                reconnectTimer = null;
                connectSse(true);
            }, delayMs);
        };

        const connectSse = (forceRefresh = false) => {
            if (cancelled || !canUseSse) return;
            closeEventSource();
            requestScopedToken('sse', null, { forceRefresh })
                .then((sseToken) => {
                    if (cancelled || !sseToken) return;
                    const streamUrl = `${API_URL}/notifications/stream?token=${encodeURIComponent(sseToken)}`;
                    const es = new window.EventSource(streamUrl);
                    eventSource = es;
                    es.addEventListener('connected', () => {
                        if (cancelled || eventSource !== es) return;
                        sseConnectedRef.current = true;
                        retryCount = 0;
                    });
                    es.addEventListener('notification', () => {
                        if (!cancelled) loadNotifications({ silent: true });
                    });
                    es.onerror = () => {
                        // Đóng EventSource cũ ngay để tránh trình duyệt tự reconnect lặp 401 với token đã hết hạn
                        if (eventSource === es) {
                            closeEventSource();
                            scheduleReconnect();
                        } else {
                            es.close();
                        }
                    };
                })
                .catch(() => {
                    sseConnectedRef.current = false;
                    scheduleReconnect();
                });
        };

        if (canUseSse) {
            connectSse(false);
        }

        // Chỉ fallback polling 30s khi SSE chưa kết nối hoặc bị gián đoạn
        const timer = setInterval(() => {
            if (!sseConnectedRef.current && document.visibilityState === 'visible') {
                loadNotifications({ silent: true });
            }
        }, FALLBACK_POLL_INTERVAL_MS);

        const onFocusOrVisible = () => {
            if (document.visibilityState === 'visible') {
                loadNotifications({ silent: true });
                if (canUseSse && !sseConnectedRef.current && !reconnectTimer) {
                    retryCount = 0;
                    connectSse(true);
                }
            }
        };

        const onManualRefresh = () => {
            loadNotifications({ silent: true });
        };

        window.addEventListener('focus', onFocusOrVisible);
        document.addEventListener('visibilitychange', onFocusOrVisible);
        window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, onManualRefresh);
        return () => {
            cancelled = true;
            window.clearTimeout(initialLoad);
            if (reconnectTimer) clearTimeout(reconnectTimer);
            clearInterval(timer);
            closeEventSource();
            window.removeEventListener('focus', onFocusOrVisible);
            document.removeEventListener('visibilitychange', onFocusOrVisible);
            window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, onManualRefresh);
        };
    }, [user, loadNotifications]);

    // Đóng dropdown khi click bên ngoài
    useEffect(() => {
        if (!open) return undefined;
        const onDocClick = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
                setConfirmDeleteRead(false);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        return () => document.removeEventListener('mousedown', onDocClick);
    }, [open]);

    const handleToggle = () => {
        const next = !open;
        setOpen(next);
        setConfirmDeleteRead(false);
        if (next) loadNotifications({ silent: false });
    };

    const handleItemClick = async (item) => {
        if (!item.IsRead) {
            setItems((prev) =>
                prev.map((n) => (n.NotificationId === item.NotificationId ? { ...n, IsRead: true } : n)),
            );
            setUnreadCount((c) => Math.max(0, c - 1));
            setReadCount((c) => c + 1);
            markNotificationRead(item.NotificationId).catch(() => {});
        }
        setOpen(false);
        setConfirmDeleteRead(false);
        const target = resolveNotificationTarget(item, {
            canApproveMaterialRequest,
            canEditWarehouse,
        });
        navigate(target);
    };

    const handleMarkAllRead = async () => {
        if (unreadCount === 0) return;
        const prevUnread = unreadCount;
        setItems((prev) => prev.map((n) => ({ ...n, IsRead: true })));
        setUnreadCount(0);
        setReadCount((c) => c + prevUnread);
        try {
            await markAllNotificationsRead();
        } catch {
            loadNotifications({ silent: true });
        }
    };

    const handleDeleteOne = async (e, item) => {
        e.stopPropagation();
        if (!item.IsRead || deletingId === item.NotificationId) return;

        const targetId = item.NotificationId;
        const prevItems = items;
        setDeletingId(targetId);
        // Optimistic UI — giữ nguyên dropdown mở
        setItems((prev) => prev.filter((n) => n.NotificationId !== targetId));
        setReadCount((c) => Math.max(0, c - 1));

        try {
            await deleteNotification(targetId);
            toast.success('Đã xóa thông báo.');
        } catch (err) {
            setItems(prevItems);
            setReadCount((c) => c + 1);
            toast.error(err?.response?.data?.message || 'Không thể xóa thông báo.');
        } finally {
            setDeletingId(null);
        }
    };

    const handleConfirmDeleteAllRead = async () => {
        if (deletingBulk || readCount === 0) return;
        setDeletingBulk(true);
        const prevItems = items;
        const prevReadCount = readCount;

        // Optimistic UI — chỉ loại bỏ các thông báo đã đọc, giữ nguyên thông báo chưa đọc & giữ dropdown mở
        setItems((prev) => prev.filter((n) => !n.IsRead));
        setReadCount(0);
        setConfirmDeleteRead(false);

        try {
            const res = await deleteReadNotifications();
            const deletedCount = Number(res.data?.deletedCount ?? prevReadCount);
            toast.success(
                deletedCount > 0
                    ? `Đã xóa ${deletedCount} thông báo đã đọc.`
                    : 'Không có thông báo đã đọc nào để xóa.',
            );
            // Đồng bộ lại phòng trường hợp user có >20 thông báo chưa đọc ở trang sau
            loadNotifications({ silent: true });
        } catch (err) {
            setItems(prevItems);
            setReadCount(prevReadCount);
            toast.error(err?.response?.data?.message || 'Không thể xóa thông báo đã đọc.');
        } finally {
            setDeletingBulk(false);
        }
    };

    if (!user) return null;

    return (
        <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
            <button
                type="button"
                onClick={handleToggle}
                aria-label="Thông báo"
                title="Thông báo"
                style={{
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    border: open ? '1px solid #C8102E' : '1px solid #e2e8f0',
                    background: open ? '#FDECEC' : '#ffffff',
                    color: open ? '#C8102E' : '#334155',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                }}
            >
                <Bell size={18} />
                {unreadCount > 0 && (
                    <span
                        style={{
                            position: 'absolute',
                            top: -5,
                            right: -5,
                            minWidth: 18,
                            height: 18,
                            padding: '0 5px',
                            borderRadius: 999,
                            background: '#C8102E',
                            color: '#ffffff',
                            fontSize: 10,
                            fontWeight: 700,
                            lineHeight: '18px',
                            textAlign: 'center',
                            boxShadow: '0 0 0 2px #ffffff',
                        }}
                    >
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {open && (
                <div
                    style={{
                        position: 'absolute',
                        top: 'calc(100% + 10px)',
                        right: 0,
                        width: 400,
                        maxWidth: '92vw',
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 14,
                        boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
                        zIndex: 1200,
                        overflow: 'hidden',
                    }}
                >
                    {/* Header dropdown */}
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '12px 14px',
                            borderBottom: '1px solid #f1f5f9',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 14.5, color: '#0f172a' }}>Thông báo</strong>
                            {unreadCount > 0 && (
                                <span
                                    style={{
                                        padding: '1px 7px',
                                        borderRadius: 999,
                                        background: '#FDECEC',
                                        color: '#C8102E',
                                        fontSize: 11,
                                        fontWeight: 700,
                                    }}
                                >
                                    {unreadCount} mới
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={handleMarkAllRead}
                            disabled={unreadCount === 0}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                border: 'none',
                                background: 'transparent',
                                color: unreadCount > 0 ? '#17375E' : '#94a3b8',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: unreadCount > 0 ? 'pointer' : 'default',
                            }}
                        >
                            <CheckCheck size={14} />
                            <span>Đánh dấu tất cả đã đọc</span>
                        </button>
                    </div>

                    {/* Tabs lọc nhanh: Tất cả | Chưa đọc + Nút Xóa đã đọc */}
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '8px 14px',
                            borderBottom: '1px solid #f1f5f9',
                            background: '#f8fafc',
                        }}
                    >
                        <div style={{ display: 'flex', gap: 6 }}>
                            {[
                                { key: 'all', label: 'Tất cả' },
                                { key: 'unread', label: `Chưa đọc${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
                            ].map((t) => (
                                <button
                                    key={t.key}
                                    type="button"
                                    onClick={() => {
                                        setFilter(t.key);
                                        setConfirmDeleteRead(false);
                                    }}
                                    style={{
                                        padding: '4px 12px',
                                        borderRadius: 999,
                                        border: 'none',
                                        fontSize: 12,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        background: filter === t.key ? '#17375E' : '#e2e8f0',
                                        color: filter === t.key ? '#ffffff' : '#475569',
                                    }}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        {readCount > 0 && (
                            <button
                                type="button"
                                disabled={deletingBulk}
                                onClick={() => setConfirmDeleteRead((v) => !v)}
                                onMouseEnter={() => setHoverBulkBtn(true)}
                                onMouseLeave={() => setHoverBulkBtn(false)}
                                title={`Xóa ${readCount} thông báo đã đọc`}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '4px 8px',
                                    borderRadius: 8,
                                    border: 'none',
                                    background: hoverBulkBtn || confirmDeleteRead ? '#FDECEC' : 'transparent',
                                    color: hoverBulkBtn || confirmDeleteRead ? '#C8102E' : '#64748b',
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: deletingBulk ? 'default' : 'pointer',
                                    transition: 'all 0.15s ease',
                                }}
                            >
                                <Trash2 size={13} />
                                <span>Xóa đã đọc ({readCount})</span>
                            </button>
                        )}
                    </div>

                    {/* Thanh xác nhận nhanh xóa hàng loạt thông báo đã đọc */}
                    {confirmDeleteRead && readCount > 0 && (
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                padding: '9px 14px',
                                background: '#FFF5F5',
                                borderBottom: '1px solid #FECACA',
                                fontSize: 12,
                                color: '#7F1D1D',
                            }}
                        >
                            <span style={{ fontWeight: 500 }}>
                                Xóa tất cả <strong>{readCount}</strong> thông báo đã đọc?
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                <button
                                    type="button"
                                    disabled={deletingBulk}
                                    onClick={() => setConfirmDeleteRead(false)}
                                    style={{
                                        padding: '4px 10px',
                                        borderRadius: 6,
                                        border: '1px solid #cbd5e1',
                                        background: '#ffffff',
                                        color: '#475569',
                                        fontSize: 11.5,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                    }}
                                >
                                    Hủy
                                </button>
                                <button
                                    type="button"
                                    disabled={deletingBulk}
                                    onClick={handleConfirmDeleteAllRead}
                                    style={{
                                        padding: '4px 10px',
                                        borderRadius: 6,
                                        border: 'none',
                                        background: '#C8102E',
                                        color: '#ffffff',
                                        fontSize: 11.5,
                                        fontWeight: 600,
                                        cursor: deletingBulk ? 'default' : 'pointer',
                                        opacity: deletingBulk ? 0.65 : 1,
                                    }}
                                >
                                    {deletingBulk ? 'Đang xóa...' : 'Xóa'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Danh sách thông báo */}
                    <div style={{ maxHeight: 400, overflowY: 'auto' }}>
                        {loading && items.length === 0 ? (
                            <div style={{ padding: 28, textAlign: 'center', fontSize: 13, color: '#64748b' }}>
                                Đang tải thông báo...
                            </div>
                        ) : items.length === 0 ? (
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: 6,
                                    padding: '32px 16px',
                                    color: '#94a3b8',
                                    fontSize: 13,
                                }}
                            >
                                <Inbox size={26} />
                                <span>
                                    {filter === 'unread' ? 'Bạn đã đọc hết tất cả thông báo.' : 'Không có thông báo nào.'}
                                </span>
                            </div>
                        ) : (
                            items.map((item) => {
                                const { Icon, color, bg } = getTypeStyle(item.Type);
                                const isUnread = !item.IsRead;
                                const isHovered = hoveredId === item.NotificationId;
                                const isDeleteHovered = hoverDeleteId === item.NotificationId;

                                return (
                                    <div
                                        key={item.NotificationId}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => handleItemClick(item)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleItemClick(item);
                                            }
                                        }}
                                        onMouseEnter={() => setHoveredId(item.NotificationId)}
                                        onMouseLeave={() => {
                                            setHoveredId(null);
                                            setHoverDeleteId(null);
                                        }}
                                        style={{
                                            position: 'relative',
                                            width: '100%',
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: 10,
                                            padding: '11px 14px',
                                            borderBottom: '1px solid #f1f5f9',
                                            background: isUnread
                                                ? isHovered
                                                    ? '#FCE0E0'
                                                    : '#FDECEC'
                                                : isHovered
                                                  ? '#f8fafc'
                                                  : '#ffffff',
                                            textAlign: 'left',
                                            cursor: 'pointer',
                                            transition: 'background 0.12s ease',
                                            boxSizing: 'border-box',
                                        }}
                                    >
                                        <span
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                width: 32,
                                                height: 32,
                                                borderRadius: 999,
                                                background: bg,
                                                color,
                                                flexShrink: 0,
                                                marginTop: 2,
                                            }}
                                        >
                                            <Icon size={16} />
                                        </span>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: 6,
                                                }}
                                            >
                                                <span
                                                    style={{
                                                        fontSize: 13,
                                                        fontWeight: isUnread ? 700 : 600,
                                                        color: '#0f172a',
                                                        lineHeight: 1.3,
                                                    }}
                                                >
                                                    {item.Title}
                                                </span>
                                                {isUnread ? (
                                                    <span
                                                        style={{
                                                            width: 8,
                                                            height: 8,
                                                            borderRadius: 999,
                                                            background: '#C8102E',
                                                            flexShrink: 0,
                                                        }}
                                                    />
                                                ) : (
                                                    isHovered && (
                                                        <button
                                                            type="button"
                                                            aria-label="Xóa thông báo này"
                                                            title="Xóa thông báo đã đọc"
                                                            disabled={deletingId === item.NotificationId}
                                                            onClick={(e) => handleDeleteOne(e, item)}
                                                            onMouseEnter={() => setHoverDeleteId(item.NotificationId)}
                                                            onMouseLeave={() => setHoverDeleteId(null)}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                width: 24,
                                                                height: 24,
                                                                borderRadius: 6,
                                                                border: 'none',
                                                                background: isDeleteHovered ? '#FEE2E2' : 'transparent',
                                                                color: isDeleteHovered ? '#C8102E' : '#94a3b8',
                                                                cursor: 'pointer',
                                                                flexShrink: 0,
                                                                transition: 'all 0.12s ease',
                                                            }}
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    )
                                                )}
                                            </div>
                                            <div
                                                style={{
                                                    marginTop: 3,
                                                    fontSize: 12,
                                                    color: '#475569',
                                                    lineHeight: 1.45,
                                                    wordBreak: 'break-word',
                                                }}
                                            >
                                                {item.Message}
                                            </div>
                                            <div style={{ marginTop: 4, fontSize: 11, color: '#94a3b8' }}>
                                                {formatRelativeTime(item.CreatedAt)}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
