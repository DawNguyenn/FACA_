import { Link } from 'react-router-dom';
import { ClipboardCheck, ClipboardList, FileText, Plus, Search } from 'lucide-react';

/**
 * QuickActionsStrip — Thanh thao tác nhanh đặt ngay dưới Hero Banner:
 * - Bên trái: Lời chào người dùng gọn gàng.
 * - Bên phải: Cụm nút hành động nhanh 1-click (kèm Việc của tôi có badge đếm việc cần xử lý/quá hạn).
 */
export default function QuickActionsStrip({
    user,
    t,
    workspaceCount = 0,
    hasOverdueWorkspace = false,
}) {
    const displayName = user?.full_name || user?.username || 'FACTS User';

    const actions = [
        {
            to: '/warehouse/material-issuance',
            icon: Plus,
            label: t('home.quickNewRequest'),
            primary: true,
        },
        {
            to: '/work',
            icon: ClipboardList,
            label: t('home.quickMyWorkspace', { defaultValue: 'Việc của tôi' }),
            badge: workspaceCount > 0 ? workspaceCount : null,
            badgeUrgent: hasOverdueWorkspace,
        },
        {
            to: '/search',
            icon: Search,
            label: t('home.quickSearchFaca'),
        },
        {
            to: '/warehouse/stocktake',
            icon: ClipboardCheck,
            label: t('home.quickStocktake'),
        },
        {
            to: '/issues/reports',
            icon: FileText,
            label: t('home.quickExportReports'),
        },
    ];

    return (
        <section className="home-quick-strip" aria-label={t('home.quickNewRequest')}>
            <div className="home-quick-greeting">
                <span className="home-quick-welcome">
                    {t('home.welcomeBack')}{' '}
                    <strong className="home-quick-user" title={displayName}>
                        {displayName}
                    </strong>
                </span>
            </div>

            <div className="home-quick-actions">
                {actions.map((act) => {
                    const Icon = act.icon;
                    return (
                        <Link
                            key={act.to}
                            to={act.to}
                            className={`home-quick-btn ${act.primary ? 'home-quick-btn--primary' : ''} ${act.badge ? 'home-quick-btn--with-badge' : ''}`}
                            title={act.label}
                        >
                            <Icon size={15} strokeWidth={1.8} />
                            <span className="home-quick-btn-label">{act.label}</span>
                            {act.badge != null && (
                                <span
                                    className={`home-quick-badge home-ops-tabular ${act.badgeUrgent ? 'home-quick-badge--urgent' : ''}`}
                                >
                                    {act.badge > 99 ? '99+' : act.badge}
                                </span>
                            )}
                        </Link>
                    );
                })}
            </div>
        </section>
    );
}
