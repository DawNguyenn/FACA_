import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Cpu, FileText, Package, LayoutDashboard, LogOut, LogIn, UserCircle, User,
    Menu, X, ShieldCheck, Search, Loader, ChevronDown, Languages,
    KeyRound, Pencil, History, Layers
} from 'lucide-react';
import axios from 'axios';
import { canEditWarehouseUser } from '../../services/authUtils';
import { LANGUAGES } from '../../i18n';
import '../../styles/Header.css';

const Header = () => {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [openDropdown, setOpenDropdown] = useState(null); 
    const [searchQuery, setSearchQuery] = useState('');
    const [pendingRequests, setPendingRequests] = useState(0);

    // Đổi ngôn ngữ nhanh ngay trong User Dropdown Menu (đồng bộ Profile/localStorage/DB)
    const handleQuickLanguage = (code) => {
        if (code && code !== i18n.language) i18n.changeLanguage(code);
        if (code) {
            localStorage.setItem('app_language', code);
            localStorage.setItem('language', code);
        }
    };

    // Thông tin người dùng lấy từ Backend API
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

    // Gọi API lấy thông tin cá nhân
    useEffect(() => {
        const fetchUser = async () => {
            const token = localStorage.getItem('token');
            if (!token) {
                setUser(null);
                setLoading(false);
                return;
            }

            try {
                const res = await axios.get(`${API_URL}/auth/me`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                const data = res.data?.user || res.data;
                setUser(data);
                if (data) {
                    localStorage.setItem('user', JSON.stringify(data));
                }
            } catch (err) {
                console.error('Không thể xác thực token qua API:', err);

                const cachedUser = localStorage.getItem('user');
                if (cachedUser) {
                    try {
                        setUser(JSON.parse(cachedUser));
                    } catch {
                        setUser(null);
                    }
                } else {
                    setUser(null);
                }
            } finally {
                setLoading(false);
            }
        };

        fetchUser();

        // Lắng nghe sự kiện cập nhật user (từ trang Profile) để refresh ngay lập tức
        const handleUserUpdated = () => fetchUser();
        window.addEventListener('user:updated', handleUserUpdated);
        return () => window.removeEventListener('user:updated', handleUserUpdated);
    }, [API_URL]);

    // Quản trị: Đếm số lượng yêu cầu cấp quyền đang chờ duyệt (pending)
    useEffect(() => {
        const loadPendingCount = async () => {
            const token = localStorage.getItem('token');
            if (!token) return;
            try {
                const res = await axios.get(`${API_URL}/role-requests/pending-count`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                setPendingRequests(res.data?.pending || 0);
            } catch {
                setPendingRequests(0);
            }
        };
        loadPendingCount();
        const onUserUpdated = () => loadPendingCount();
        window.addEventListener('user:updated', onUserUpdated);
        return () => window.removeEventListener('user:updated', onUserUpdated);
    }, [API_URL]);

    // Kiểm tra quyền Admin
    const isAdmin =
        user &&
        (user.RoleId === 1 ||
            user.role_id === 1 ||
            user.roleid === 1 ||
            String(user.RoleId || user.role_id || user.roleid || '') === '1' ||
            user.role === 'admin');

    const avatarUrl = user ? (user.avatar_url || user.AvatarUrl || user.avatarUrl) : null;

    // Quyền chỉnh sửa kho (Admin & Warehouse): dùng để hiện/ẩn mục "Edit Warehouse".
    // Các vai trò khác (User, Staff, Engineer, QA...) KHÔNG thấy mục này.
    const canEditWh = canEditWarehouseUser(user);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
        navigate('/login');
    };

    const handleSearch = (e) => {
        e.preventDefault();
        if (searchQuery.trim()) {
            navigate(`/search?q=${encodeURIComponent(searchQuery)}`);
        }
    };

    // Danh mục con menu sổ xuống
    const dropdownItems = {
        // Quản lý Lỗi: thư viện báo cáo FACA + tìm kiếm nội dung bên trong từng slide
        issues: [
            { label: t('header.facaReports'), to: '/issues/reports', icon: FileText },
            { label: t('header.slideSearch'), to: '/search', icon: Search },
        ],
        warehouse: [
            { label: t('header.warehouseExcel'), to: '/warehouse', icon: Package },
            // Edit Warehouse — RBAC: chỉ Admin (role 1) & Warehouse (role 4); các role khác ẩn hẳn khỏi dropdown
            ...(canEditWh
                ? [{ label: t('header.editWarehouse'), to: '/warehouse/edit', icon: Pencil }]
                : []),
            // Quản lý Lab (chỉ xem) — mọi role đăng nhập đều thấy
            { label: t('header.labView'), to: '/lab-view', icon: Package },
            // Chỉnh sửa dữ liệu Lab — 13 sheet Lab (CHS Y26 ... PDX thừa), dùng chung quyền Edit Warehouse
            ...(canEditWh
                ? [{ label: t('header.labManagement'), to: '/lab-management', icon: Pencil }]
                : []),
            // Leftover Y26-Y27 (chỉ xem) — mô phỏng giao diện Quản lý kho, mọi role đăng nhập đều thấy
            { label: t('header.leftoverView'), to: '/leftover-view', icon: Package },
            // Chỉnh sửa Leftover Y26-Y27 — bảng Excel-like thêm/sửa/xoá dòng, dùng chung quyền Edit Warehouse
            ...(canEditWh
                ? [{ label: t('header.leftoverManagement'), to: '/leftover-management', icon: Pencil }]
                : []),
            // Inventory Lots — đặt cuối cùng
            { label: t('header.warehouseLots'), to: '/warehouse/inventory-lots', icon: Layers },
        ],
        admin: [
            { label: t('header.adminUsers'), to: '/admin/users', icon: ShieldCheck },
            {
                label: t('header.adminRoleRequests'),
                to: '/admin/role-requests',
                icon: KeyRound,
                badge: pendingRequests > 0 ? pendingRequests : null,
            },
            // Nhật ký & lịch sử chỉnh sửa — đặt ngay dưới "Quản lý yêu cầu cấp quyền".
            // Mọi user đã đăng nhập đều xem được (icon History = lịch sử).
            { label: t('header.auditLog'), to: '/warehouse/audit', icon: History },
        ],
    };

    const toggleDropdown = (name) => {
        setOpenDropdown(openDropdown === name ? null : name);
    };

    const closeDropdowns = () => {
        setOpenDropdown(null);
        setIsMenuOpen(false);
    };

    return (
        <header className="main-header">
            <div className="header-container">
                {/* Brand Logo */}
                <Link to="/" className="header-brand">
                    <div className="brand-icon">
                        <Cpu size={24} color="#ffffff" />
                    </div>
                    <div className="brand-text">
                        <span className="brand-title">FACTS</span>
                        <span className="brand-subtitle">LG Innotek Vietnam</span>
                    </div>
                </Link>

                {/* Mobile Menu Toggle Button */}
                <button className="mobile-toggle-btn" onClick={() => setIsMenuOpen(!isMenuOpen)}>
                    {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
                </button>

                {/* Navigation Links */}
                <nav className={`header-nav ${isMenuOpen ? 'nav-open' : ''}`}>
                    {/* Trang chủ */}
                    <div className={`nav-item ${location.pathname === '/' ? 'active' : ''}`} onClick={closeDropdowns}>
                        <LayoutDashboard size={18} />
                        <Link to="/" style={{ color: 'inherit', textDecoration: 'none' }}>
                            <span>{t('header.home')}</span>
                        </Link>
                    </div>

                    {/* Quan ly Loi - menu con: Thu vien bao cao FACA + Tim kiem slide */}
                    <div
                        className={`nav-item nav-dropdown ${location.pathname.startsWith('/issues') || location.pathname === '/search' ? 'active' : ''}`}
                        onClick={() => toggleDropdown('issues')}
                        aria-expanded={openDropdown === 'issues'}
                    >
                        <FileText size={18} />
                        <span>{t('header.issues')}</span>
                        <ChevronDown size={14} className="nav-chevron" />
                        {openDropdown === 'issues' && (
                            <div className="nav-dropdown-menu" onClick={closeDropdowns}>
                                {dropdownItems.issues.map((item) => (
                                    <Link key={item.to} to={item.to} className="nav-dropdown-item" onClick={closeDropdowns}>
                                        <item.icon size={16} />
                                        <span className="nav-dropdown-label">{item.label}</span>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Kho NPI & Vat tu */}
                    <div
                        className={`nav-item nav-dropdown ${(location.pathname.startsWith('/warehouse') || location.pathname.startsWith('/lab-management') || location.pathname.startsWith('/leftover')) && location.pathname !== '/warehouse/audit' ? 'active' : ''}`}
                        onClick={() => toggleDropdown('warehouse')}
                        aria-expanded={openDropdown === 'warehouse'}
                    >
                        <Package size={18} />
                        <span>{t('header.inventory')}</span>
                        <ChevronDown size={14} className="nav-chevron" />
                        {openDropdown === 'warehouse' && (
                            <div className="nav-dropdown-menu" onClick={closeDropdowns}>
                                {dropdownItems.warehouse.map((item) => (
                                    <Link key={item.to} to={item.to} className="nav-dropdown-item" onClick={closeDropdowns}>
                                        <item.icon size={16} />
                                        <span className="nav-dropdown-label">{item.label}</span>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Menu Admin */}
                    {isAdmin && (
                        <div
                            className={`nav-item nav-dropdown ${location.pathname.startsWith('/admin') || location.pathname === '/warehouse/audit' ? 'active' : ''}`}
                            onClick={() => toggleDropdown('admin')}
                            aria-expanded={openDropdown === 'admin'}
                        >
                            <ShieldCheck size={18} />
                            <span>{t('header.admin')}</span>
                            <ChevronDown size={14} className="nav-chevron" />
                            {openDropdown === 'admin' && (
                                <div className="nav-dropdown-menu" onClick={closeDropdowns}>
                                    {dropdownItems.admin.map((item) => (
                                        <Link key={item.to} to={item.to} className="nav-dropdown-item" onClick={closeDropdowns}>
                                            <item.icon size={16} />
                                            <span className="nav-dropdown-label">{item.label}</span>
                                            {item.badge && <span className="nav-dropdown-badge">{item.badge}</span>}
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </nav>

                {/* Search Bar */}
                <form className="header-search-form" onSubmit={handleSearch}>
                    <Search size={16} className="search-icon" />
                    <input
                        type="text"
                        className="search-input"
                        placeholder={t('header.searchPlaceholder')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </form>

                {/* User Profile Area */}
                <div className="header-user-area">
                    {loading ? (
                        <div className="user-profile-dropdown header-loading">
                            <div className="avatar-circle">
                                <Loader size={18} color="#c00000" className="loading-spinner" />
                            </div>
                            <div className="user-info-text">
                                <span className="user-name">{t('common.loading')}</span>
                            </div>
                        </div>
                    ) : user ? (
                        <>
                            <div className="user-profile-dropdown" onClick={() => setIsProfileOpen(!isProfileOpen)}>
                                <div className="avatar-circle">
                                    {avatarUrl ? (
                                        <img src={avatarUrl} alt="avatar" className="avatar-img" />
                                    ) : (
                                        <User size={18} color="#c00000" />
                                    )}
                                </div>
                                <div className="user-info-text">
                                    <span className="user-name">{user.fullName || user.full_name || user.Username || user.username || user.email}</span>
                                    <span className="user-dept">{user.department || user.Department || t('header.defaultDept')}</span>
                                </div>
                            </div>

                            {isProfileOpen && (
                                <div className="profile-popover" onMouseLeave={() => setIsProfileOpen(false)}>
                                    <div className="popover-header">
                                        <strong>{user.fullName || user.full_name || user.Username || user.username}</strong>
                                        <span>{user.email || user.Email}</span>
                                    </div>
                                    <hr />
                                    <button
                                        className="popover-logout-btn popover-profile-btn"
                                        onClick={() => {
                                            setIsProfileOpen(false);
                                            navigate('/profile');
                                        }}
                                    >
                                        <UserCircle size={16} />
                                        <span>{t('common.profile')}</span>
                                    </button>
                                    <button
                                        className="popover-logout-btn popover-profile-btn"
                                        onClick={() => {
                                            setIsProfileOpen(false);
                                            navigate('/request-role');
                                        }}
                                    >
                                        <KeyRound size={16} />
                                        <span>{t('header.requestRole')}</span>
                                    </button>
                                    {/* Mục Ngôn ngữ: chuyển nhanh vi/en/ko ngay trong menu, dưới Xin cấp quyền */}
                                    <div className="popover-language-block">
                                        <div className="popover-language-title">
                                            <Languages size={16} />
                                            <span>{t('common.language')}</span>
                                        </div>
                                        <div className="popover-language-options" role="group" aria-label="Language / Ngôn ngữ / 언어">
                                            {LANGUAGES.map((lang) => (
                                                <button
                                                    key={lang.code}
                                                    type="button"
                                                    className={`popover-language-option ${i18n.language === lang.code ? 'active' : ''}`}
                                                    onClick={() => handleQuickLanguage(lang.code)}
                                                    title={lang.label}
                                                >
                                                    <span className="popover-language-flag">{lang.flag}</span>
                                                    <span>{lang.code.toUpperCase()}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <hr />
                                    <button className="popover-logout-btn" onClick={handleLogout}>
                                        <LogOut size={16} />
                                        <span>{t('common.signOut')}</span>
                                    </button>
                                </div>
                            )}
                        </>
                    ) : (
                        <Link to="/login" className="signin-link">
                            <LogIn size={16} />
                            <span>{t('common.signIn')}</span>
                        </Link>
                    )}
                </div>
            </div>
        </header>
    );
};

export default Header;