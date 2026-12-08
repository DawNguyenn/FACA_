import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Cpu, FileText, Package, LayoutDashboard, LogOut, LogIn, UserCircle, User,
    Menu, X, ShieldCheck, Search, Loader, ChevronDown, Languages,
    KeyRound, Pencil, History, Layers, ArrowDownToLine, ArrowUpFromLine, ClipboardCheck,
    ClipboardList, CheckSquare, ArrowLeftRight, FlaskConical
} from 'lucide-react';
import axios from 'axios';
import { canEditWarehouseUser, getUserRoleId, ROLE_ID } from '../../services/authUtils';
import { LANGUAGES } from '../../i18n';
import '../../styles/Header.css';

const Header = () => {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [openDropdown, setOpenDropdown] = useState(null);
    const [activeWarehouseSubgroup, setActiveWarehouseSubgroup] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [pendingRequests, setPendingRequests] = useState(0);

    const handleQuickLanguage = (code) => {
        if (code && code !== i18n.language) i18n.changeLanguage(code);
        if (code) {
            localStorage.setItem('app_language', code);
            localStorage.setItem('language', code);
        }
    };

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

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

        const handleUserUpdated = () => fetchUser();
        window.addEventListener('user:updated', handleUserUpdated);
        return () => window.removeEventListener('user:updated', handleUserUpdated);
    }, [API_URL]);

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

    const isAdmin =
        user &&
        (user.RoleId === 1 ||
            user.role_id === 1 ||
            user.roleid === 1 ||
            String(user.RoleId || user.role_id || user.roleid || '') === '1' ||
            user.role === 'admin');

    const avatarUrl = user ? (user.avatar_url || user.AvatarUrl || user.avatarUrl) : null;
    const canEditWh = canEditWarehouseUser(user);
    // Chỉ ADMIN được vào trang duyệt phiếu NPI (R&D PM Confirm)
    const canConfirmPm =
        user && getUserRoleId(user) === ROLE_ID.ADMIN;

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

    // Cấu trúc nhóm cho "Kho & Vật tư" theo sơ đồ: Kho / Lab / LeftOver
    const warehouseGroups = [
        {
            key: 'kho',
            title: 'Kho',
            icon: Package,
            items: [
                { label: 'Quản lý kho', to: '/warehouse', icon: Package },
                ...(canEditWh
                    ? [{ label: 'Chỉnh sửa dữ liệu kho', to: '/warehouse/edit', icon: Pencil }]
                    : []),
                { label: 'Yêu cầu cấp liệu', to: '/warehouse/material-issuance', icon: ArrowUpFromLine },
                { label: 'Quản lý MBOM', to: '/mbom-management', icon: ClipboardList },
                ...(canConfirmPm
                    ? [{ label: 'Duyệt phiếu NPI', to: '/npi/pm-confirm', icon: ClipboardCheck }]
                    : []),
                      ...(canEditWh
                    ? [{ label: 'Xuất kho NPI ', to: '/npi/warehouse-confirm', icon: Package }]
                    : []),
                ...(canEditWh
                    ? [{ label: 'Lịch sử cấp liệu', to: '/warehouse/stocktake', icon: ClipboardCheck }]
                    : []),
                { label: 'Tồn kho', to: '/warehouse/inventory-lots', icon: Layers },
            ],
        },
        {
            key: 'lab',
            title: 'Lab',
            icon: FlaskConical,
            items: [
                { label: 'Quản lý lab', to: '/lab-view', icon: FlaskConical },
                ...(canEditWh
                    ? [{ label: 'Chỉnh sửa dữ liệu lab', to: '/lab-management', icon: Pencil }]
                    : []),
                { label: 'Yêu cầu nhặt mẫu Lab', to: '/warehouse/picking-request', icon: ClipboardList },
                ...(canEditWh
                    ? [{ label: t('header.labInbound'), to: '/warehouse/inbound', icon: ArrowDownToLine }]
                    : []),
                ...(canEditWh
                    ? [{ label: 'Quản lý nhặt hàng Lab', to: '/lab-picking-manager', icon: CheckSquare }]
                    : []),
                { label: 'Lịch sử xuất nhập Lab', to: '/warehouse/transactions', icon: ArrowLeftRight },
            ],
        },
        {
            key: 'leftover',
            title: 'LeftOver',
            icon: Layers,
            items: [
                { label: 'Quản lý LeftOver', to: '/leftover-view', icon: Package },
                ...(canEditWh
                    ? [{ label: 'Chỉnh sửa LeftOver', to: '/leftover-management', icon: Pencil }]
                    : []),
            ],
        },
    ];

    const dropdownItems = {
        issues: [
            { label: t('header.facaReports'), to: '/issues/reports', icon: FileText },
            { label: t('header.slideSearch'), to: '/search', icon: Search },
        ],
        admin: [
            { label: t('header.adminUsers'), to: '/admin/users', icon: ShieldCheck },
            {
                label: t('header.adminRoleRequests'),
                to: '/admin/role-requests',
                icon: KeyRound,
                badge: pendingRequests > 0 ? pendingRequests : null,
            },
            { label: t('header.auditLog'), to: '/warehouse/audit', icon: History },
        ],
    };

    const toggleDropdown = (name) => {
        setOpenDropdown((prev) => {
            const next = prev === name ? null : name;
            if (name === 'warehouse') {
                setActiveWarehouseSubgroup(null);
            }
            return next;
        });
    };

    const toggleWarehouseSubgroup = (e, groupKey) => {
        e.stopPropagation();
        setActiveWarehouseSubgroup((prev) => (prev === groupKey ? null : groupKey));
    };

    const closeDropdowns = () => {
        setOpenDropdown(null);
        setActiveWarehouseSubgroup(null);
        setIsMenuOpen(false);
    };

    const isWarehouseSectionActive =
        (location.pathname.startsWith('/warehouse') ||
            location.pathname.startsWith('/npi') ||
            location.pathname.startsWith('/leftover') ||
            location.pathname.startsWith('/lab-view') ||
            location.pathname.startsWith('/lab-management') ||
            location.pathname.startsWith('/lab-picking-manager') ||
            location.pathname.startsWith('/picking-request')) &&
        location.pathname !== '/warehouse/audit';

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

                    {/* Quản lý Lỗi */}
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

                    {/* Kho & Vật tư: Ban đầu chỉ hiện 3 mục Kho, Lab, LeftOver; click vào mới bung mục con */}
                    <div
                        className={`nav-item nav-dropdown ${isWarehouseSectionActive ? 'active' : ''}`}
                        onClick={() => toggleDropdown('warehouse')}
                        aria-expanded={openDropdown === 'warehouse'}
                    >
                        <Package size={18} />
                        <span>Kho & Vật tư</span>
                        <ChevronDown size={14} className="nav-chevron" />
                        {openDropdown === 'warehouse' && (
                            <div
                                className="nav-dropdown-menu nav-dropdown-menu--accordion"
                                onClick={(e) => e.stopPropagation()}
                            >
                                {warehouseGroups.map((group) => {
                                    const GroupIcon = group.icon;
                                    const isExpanded = activeWarehouseSubgroup === group.key;

                                    return (
                                        <div key={group.key} className="nav-subgroup">
                                            <button
                                                type="button"
                                                className={`nav-subgroup-trigger ${isExpanded ? 'is-open' : ''}`}
                                                onClick={(e) => toggleWarehouseSubgroup(e, group.key)}
                                                aria-expanded={isExpanded}
                                            >
                                                <span className="nav-subgroup-left">
                                                    <GroupIcon size={15} />
                                                    <span>{group.title}</span>
                                                </span>
                                                <ChevronDown
                                                    size={14}
                                                    className={`nav-subgroup-chevron ${isExpanded ? 'rotated' : ''}`}
                                                />
                                            </button>

                                            {isExpanded && (
                                                <div className="nav-subgroup-items">
                                                    {group.items.map((item) => {
                                                        const ItemIcon = item.icon;
                                                        return (
                                                            <Link
                                                                key={`${group.key}-${item.to}`}
                                                                to={item.to}
                                                                className={`nav-dropdown-item nav-subgroup-item ${location.pathname === item.to ? 'active' : ''}`}
                                                                onClick={closeDropdowns}
                                                            >
                                                                <ItemIcon size={15} />
                                                                <span className="nav-dropdown-label">{item.label}</span>
                                                            </Link>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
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