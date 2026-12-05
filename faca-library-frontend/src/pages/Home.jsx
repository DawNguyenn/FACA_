import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { FileText, Package, BookOpen, Boxes, ArrowRight, FlaskConical, Cpu, Trash2 } from 'lucide-react';
import HeroSlider from '../components/home/HeroSlider';
import { fetchWarehouseRows, fetchWarehouseSources } from '../services/warehouseService';
import { LAB_FALLBACK_SOURCES, isLabSource } from '../components/lab/labConfig';
import '../styles/Home.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const formatNumber = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

const Home = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [stats, setStats] = useState(null);
    const [statsLoading, setStatsLoading] = useState(true);

    useEffect(() => {
        // Kiem tra phien dang nhap
        const storedUser = localStorage.getItem('user');
        const token = localStorage.getItem('token');

        if (!token || !storedUser) {
            // Neu chua dang nhap, da ve trang Login
            navigate('/login');
        } else {
            setUser(JSON.parse(storedUser));
        }
    }, [navigate]);

    // So lieu that cho Trang chu: GET /api/dashboard/stats
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token) return;
        const controller = new AbortController();
        const loadStats = async () => {
            setStatsLoading(true);
            try {
                const res = await axios.get(`${API_URL}/dashboard/stats`, {
                    headers: { Authorization: `Bearer ${token}` },
                    signal: controller.signal,
                });
                setStats(res.data?.data || null);
            } catch (err) {
                if (!axios.isCancel(err)) {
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

    // Tổng số mẫu thử Lab: cộng totalRows của 13 sheet Lab (dbo.Lab_*).
    // Backend /dashboard/stats chưa có labCount nên frontend tự gộp: mỗi sheet
    // chỉ gọi 1 request nhẹ (page=1, limit=1) để lấy pagination.totalRows.
    const [labTotal, setLabTotal] = useState(null);
    useEffect(() => {
        let alive = true;
        const loadLabTotal = async () => {
            try {
                // Ưu tiên số backend trả về (labCount/totalLabRecords) khi đã nâng cấp API.
                const backendTotal = Number(
                    stats?.labCount ?? stats?.totalLabRecords ?? Number.NaN,
                );
                if (Number.isFinite(backendTotal) && backendTotal >= 0) {
                    if (alive) setLabTotal(backendTotal);
                    return;
                }
                const res = await fetchWarehouseSources();
                const list = (res?.success && Array.isArray(res.sources) && res.sources.length
                    ? res.sources
                    : LAB_FALLBACK_SOURCES
                ).filter((s) => isLabSource(s.key));
                if (!list.length) {
                    if (alive) setLabTotal(0);
                    return;
                }
                const counts = await Promise.all(
                    list.map((s) =>
                        fetchWarehouseRows(s.key, { page: 1, limit: 1 })
                            .then((r) => Number(r?.pagination?.totalRows) || 0)
                            .catch(() => 0),
                    ),
                );
                if (alive) setLabTotal(counts.reduce((a, b) => a + b, 0));
            } catch {
                if (alive) setLabTotal(null);
            }
        };
        loadLabTotal();
        return () => { alive = false; };
    }, [stats]);

    if (!user) return null;

    // Thong ke nhanh (KPI Stats Bar) — DU LIEU THAT tu backend
    const kpis = [
        { icon: FileText, value: statsLoading ? '...' : formatNumber(stats?.facaReports), label: t('home.kpiReports'), color: '#60a5fa', to: '/issues/reports' },
        { icon: Cpu, value: statsLoading ? '...' : formatNumber(stats?.inventoryLots), label: t('home.kpiInventory'), color: '#34d399', to: '/warehouse' },
        { icon: FlaskConical, value: labTotal == null ? '...' : formatNumber(labTotal), label: t('home.kpiLab'), color: '#fb7185', to: '/lab-view' },
        { icon: Package, value: statsLoading ? '...' : formatNumber(stats?.leftoverCount ?? labTotal), label: t('home.kpiLeftover'), color: '#10b981', to: '/leftover-view' },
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
            {/* ====== Hero Banner Slider + KPI ====== */}
            <section className="home-hero">
                {/* Vùng banner động phía trên (chữ + minh họa đổi theo slide) */}
                <HeroSlider t={t} />

                {/* Khối 3 Stat Card cố định phía dưới, không đổi theo slide */}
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
