import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    FileText,
    Package,
    BookOpen,
    Boxes,
    ArrowRight,
    ArrowUpRight,
    FlaskConical,
    Cpu,
} from 'lucide-react';
import HeroSlider from '../components/home/HeroSlider';
import QuickActionsStrip from '../components/home/QuickActionsStrip';
import HomeAnnouncementsSection from '../components/home/HomeAnnouncementsSection';
import HomeOperationsSection from '../components/home/HomeOperationsSection';
import { getCurrentUser } from '../services/authUtils';
import { useHomeOperationalData } from '../hooks/useHomeOperationalData';
import { useOperations } from '../hooks/useOperations';
import '../styles/Home.css';

const formatNumber = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

const Home = () => {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const [user] = useState(() => getCurrentUser());
    const ops = useHomeOperationalData(user);
    const workspaceQuery = useOperations('workspace');
    const workspaceTasks = workspaceQuery.data || [];
    const overdueWorkspaceCount = workspaceTasks.filter(
        (task) => task.minutesLeft != null && task.minutesLeft < 0
    ).length;
    const workspaceBadgeCount =
        workspaceQuery.data != null ? workspaceTasks.length : ops.counts.pendingTotal || 0;
    const { stats, statsLoading } = ops;

    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token || !user) {
            navigate('/login');
        }
    }, [navigate, user]);

    if (!user) return null;

    // Thống kê nhanh (KPI Stats Bar) — Clickable đi thẳng tới phân hệ tương ứng
    const kpis = [
        {
            icon: FileText,
            value: statsLoading ? '...' : formatNumber(stats?.facaReports),
            label: t('home.kpiReports'),
            color: '#60a5fa',
            to: '/issues/reports',
        },
        {
            icon: Cpu,
            value: statsLoading ? '...' : formatNumber(stats?.inventoryLots),
            label: t('home.kpiInventory'),
            color: '#34d399',
            to: '/warehouse',
        },
        {
            icon: FlaskConical,
            value: statsLoading ? '...' : formatNumber(stats?.labCount),
            label: t('home.kpiLab'),
            color: '#fb7185',
            to: '/lab-view',
        },
        {
            icon: Package,
            value: statsLoading ? '...' : formatNumber(stats?.leftoverCount),
            label: t('home.kpiLeftover'),
            color: '#10b981',
            to: '/leftover-view',
        },
    ];

    // 4 thẻ Tính năng chính (kèm badge số liệu/trạng thái nhanh ở góc phải)
    const features = [
        {
            to: '/issues/reports',
            icon: BookOpen,
            title: t('home.featureReportsTitle'),
            desc: t('home.featureReportsDesc'),
            badge:
                ops.counts.reportsThisWeek > 0
                    ? t('home.badgeNewThisWeek', { count: ops.counts.reportsThisWeek })
                    : stats?.facaReports != null
                      ? t('home.badgeTotalRecords', { count: formatNumber(stats.facaReports) })
                      : t('home.badgeSynced'),
            badgeTone: ops.counts.reportsThisWeek > 0 ? 'info' : 'neutral',
        },
        {
            to: '/warehouse',
            icon: Boxes,
            title: t('home.featureInventoryTitle'),
            desc: t('home.featureInventoryDesc'),
            badge:
                ops.counts.pendingTotal > 0
                    ? t('home.badgePendingOpen', { count: ops.counts.pendingTotal })
                    : stats?.inventoryLots != null
                      ? t('home.badgeTotalRecords', { count: formatNumber(stats.inventoryLots) })
                      : t('home.badgeSynced'),
            badgeTone: ops.counts.pendingTotal > 0 ? 'warning' : 'neutral',
        },
        {
            to: '/lab-view',
            icon: FlaskConical,
            title: t('home.featureLabTitle'),
            desc: t('home.featureLabDesc'),
            badge:
                stats?.labCount != null
                    ? t('home.badgeTotalRecords', { count: formatNumber(stats.labCount) })
                    : t('home.badgeSynced'),
            badgeTone: 'neutral',
        },
        {
            to: '/leftover-view',
            icon: Package,
            title: t('home.featureLeftoverTitle'),
            desc: t('home.featureLeftoverDesc'),
            badge:
                stats?.leftoverCount != null
                    ? t('home.badgeTotalRecords', { count: formatNumber(stats.leftoverCount) })
                    : t('home.badgeSynced'),
            badgeTone: 'neutral',
        },
    ];

    return (
        <div className="home-container">
            {/* ====== 1. Hero Banner Slider (tinh gọn Above-the-fold) + 4 Clickable KPI Cards ====== */}
            <section className="home-hero">
                <HeroSlider t={t}>
                    <div className="home-stats">
                        {kpis.map((stat) => (
                            <Link
                                to={stat.to}
                                className="home-stat-item"
                                key={stat.label}
                                title={stat.label}
                            >
                                <stat.icon size={24} color={stat.color} className="home-stat-icon" />
                                <div className="home-stat-copy">
                                    <span className="home-stat-value home-ops-tabular">
                                        {stat.value}
                                    </span>
                                    <span className="home-stat-label">{stat.label}</span>
                                </div>
                                <ArrowUpRight
                                    size={15}
                                    className="home-stat-arrow"
                                    aria-hidden="true"
                                />
                            </Link>
                        ))}
                    </div>
                </HeroSlider>
            </section>

            {/* ====== 2. Thanh Thao tác nhanh (Quick Actions Strip) ====== */}
            <QuickActionsStrip
                user={user}
                t={t}
                workspaceCount={workspaceBadgeCount}
                hasOverdueWorkspace={overdueWorkspaceCount > 0}
            />

            {/* ====== 3. Khối Tính năng chính (4 Feature Cards Equal-Height + Status Badge) ====== */}
            <section className="home-features">
                <h2 className="home-section-title">{t('home.mainFeatures')}</h2>
                <div className="home-features-grid">
                    {features.map((feature) => (
                        <Link to={feature.to} className="home-feature-card" key={feature.to}>
                            <div className="home-feature-top">
                                <div className="home-feature-icon">
                                    <feature.icon size={24} strokeWidth={1.9} />
                                </div>
                                <span
                                    className={`home-feature-badge home-feature-badge--${feature.badgeTone} home-ops-tabular`}
                                    title={feature.badge}
                                >
                                    {feature.badge}
                                </span>
                            </div>
                            <h3 className="home-feature-title">{feature.title}</h3>
                            <p className="home-feature-desc">{feature.desc}</p>
                            <span className="home-feature-link">
                                <span>{t('home.openModule')}</span>
                                <ArrowRight size={15} className="home-feature-link-arrow" />
                            </span>
                        </Link>
                    ))}
                </div>
            </section>

            {/* ====== 4. Bảng tin & Thông báo nội bộ (kèm đồng hồ thời gian thực) ====== */}
            <HomeAnnouncementsSection user={user} t={t} language={i18n.language} />

            {/* ====== 5. Khu vực Vận hành 2 cột (Hoạt động gần đây + Cảnh báo & Lối tắt) ====== */}
            {ops.failed && (
                <div role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">
                    Một số dữ liệu chưa tải được. <button className="underline" onClick={ops.retry}>Thử lại</button>
                </div>
            )}
            <HomeOperationsSection
                navigation={ops}
                user={user}
                t={t}
                loading={ops.loading}
                pendingRequests={ops.pendingRequests}
                myRequests={ops.myRequests}
                latestReports={ops.latestReports}
                notices={ops.notices}
                counts={ops.counts}
                workspaceTasks={workspaceTasks}
            />
        </div>
    );
};

export default Home;
