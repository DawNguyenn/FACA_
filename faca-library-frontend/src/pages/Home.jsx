import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, Package, BookOpen, Boxes, ArrowRight, FlaskConical, Cpu } from 'lucide-react';
import HeroSlider from '../components/home/HeroSlider';
import { fetchDashboardStats } from '../services/dashboardService';
import { getCurrentUser } from '../services/authUtils';
import '../styles/Home.css';

const formatNumber = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

const Home = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [user] = useState(() => getCurrentUser());
    const [stats, setStats] = useState(null);
    const [statsLoading, setStatsLoading] = useState(true);

    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token || !user) {
            navigate('/login');
        }
    }, [navigate, user]);

    // So lieu that cho Trang chu: GET /api/dashboard/stats
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token) return;
        const controller = new AbortController();
        const loadStats = async () => {
            setStatsLoading(true);
            try {
                const res = await fetchDashboardStats({ signal: controller.signal });
                setStats(res.data?.data || null);
            } catch (err) {
                if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
                    console.error('Khong the tai thong ke dashboard:', err);
                    setStats(null);
                }
            } finally {
                setStatsLoading(false);
            }
        };
        loadStats();
        return () => controller.abort();
    }, []);

    if (!user) return null;

    // Thống kê nhanh (KPI Stats Bar) — 1 request duy nhất từ GET /api/dashboard/stats
    const kpis = [
        { icon: FileText, value: statsLoading ? '...' : formatNumber(stats?.facaReports), label: t('home.kpiReports'), color: '#60a5fa', to: '/issues/reports' },
        { icon: Cpu, value: statsLoading ? '...' : formatNumber(stats?.inventoryLots), label: t('home.kpiInventory'), color: '#34d399', to: '/warehouse' },
        { icon: FlaskConical, value: statsLoading ? '...' : formatNumber(stats?.labCount), label: t('home.kpiLab'), color: '#fb7185', to: '/lab-view' },
        { icon: Package, value: statsLoading ? '...' : formatNumber(stats?.leftoverCount), label: t('home.kpiLeftover'), color: '#10b981', to: '/leftover-view' },
    ];

    // Loi tat tinh nang chinh
    const features = [
        {
            to: '/issues/reports',
            icon: BookOpen,
            title: t('home.featureReportsTitle'),
            desc: t('home.featureReportsDesc')
        },
        {
            to: '/warehouse',
            icon: Boxes,
            title: t('home.featureInventoryTitle'),
            desc: t('home.featureInventoryDesc')
        },
        {
            to: '/lab-view',
            icon: FlaskConical,
            title: t('home.featureLabTitle'),
            desc: t('home.featureLabDesc')
        },
        {
            to: '/leftover-view',
            icon: Package,
            title: t('home.featureLeftoverTitle'),
            desc: t('home.featureLeftoverDesc')
        }
    ];

    return (
        <div className="home-container">
            {/* ====== Hero Banner Slider (Full-bleed background) + Glassmorphism KPI ====== */}
            <section className="home-hero">
                <HeroSlider t={t}>
                    {/* Hàng 4 Stat Card kính mờ nổi khối đè trực tiếp lên ảnh nền tràn khung */}
                    <div className="home-stats">
                        {kpis.map((stat) => (
                            <Link to={stat.to} className="home-stat-item" key={stat.label} style={{ textDecoration: 'none' }}>
                                <stat.icon size={28} color={stat.color} />
                                <div>
                                    <span className="home-stat-value">{stat.value}</span>
                                    <span className="home-stat-label">{stat.label}</span>
                                </div>
                            </Link>
                        ))}
                    </div>
                </HeroSlider>
            </section>

            {/* ====== Main Features Grid ====== */}
            <section className="home-features">
                <h2 className="home-section-title">{t('home.mainFeatures')}</h2>
                <div className="home-features-grid">
                    {features.map((feature) => (
                        <Link to={feature.to} className="home-feature-card" key={feature.to}>
                            <div className="home-feature-icon">
                                <feature.icon size={30} />
                            </div>
                            <h3 className="home-feature-title">{feature.title}</h3>
                            <p className="home-feature-desc">{feature.desc}</p>
                            <span className="home-feature-link">
                                {t('home.accessNow')} <ArrowRight size={16} />
                            </span>
                        </Link>
                    ))}
                </div>
            </section>
        </div>
    );
};

export default Home;
