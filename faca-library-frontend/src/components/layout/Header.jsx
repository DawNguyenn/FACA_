import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Cpu, FileText, Package, LayoutDashboard, LogOut, LogIn, UserCircle, User,
    Menu, X, ShieldCheck, Search, Loader, ChevronDown, Languages,
    KeyRound, Pencil, History, Layers, ArrowDownToLine, ArrowUpFromLine, ClipboardCheck,
    ClipboardList, CheckSquare, ArrowLeftRight, FlaskConical, Image, HelpCircle
} from 'lucide-react';
import { fetchPendingRoleRequestCount } from '../../services/roleRequestService';
import { useAuth } from '../../hooks/useAuth';
import { LANGUAGES } from '../../i18n';
import HeaderUserSearch from './HeaderUserSearch';
import NotificationBell from './NotificationBell';
import '../../styles/Header.css';

const Header = () => {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [openDropdown, setOpenDropdown] = useState(null);
    const [activeWarehouseSubgroup, setActiveWarehouseSubgroup] = useState(null);
    const [pendingRequests, setPendingRequests] = useState(0);
    const [isScrolled, setIsScrolled] = useState(false);

    // Sticky Header blur & đổ bóng nhẹ khi cuộn trang
    useEffect(() => {
        let ticking = false;
        const updateScroll = () => {
            const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
            setIsScrolled(scrollTop > 10);
            ticking = false;
        };

        const onScroll = () => {
            if (!ticking) {
                ticking = true;
                window.requestAnimationFrame(updateScroll);
            }
        };

        updateScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            window.removeEventListener('scroll', onScroll);
        };
    }, []);

    const handleQuickLanguage = (code) => {
        if (code && code !== i18n.language) i18n.changeLanguage(code);
        if (code) {
            localStorage.setItem('app_language', code);
            localStorage.setItem('language', code);
        }
    };

    const {
        user,
        loading,
        isAdmin,
        canApproveMaterialRequest: canConfirmPm,
        canEditWarehouse: canEditWh,
        logout,
    } = useAuth();

    useEffect(() => {
        const loadPendingCount = async () => {
            const token = localStorage.getItem('token');
            if (!token || !isAdmin) return;
            try {
                const res = await fetchPendingRoleRequestCount();
                setPendingRequests(res.data?.pending || 0);
            } catch {
                setPendingRequests(0);
            }
        };
        loadPendingCount();
        const onUserUpdated = () => loadPendingCount();
        window.addEventListener('user:updated', onUserUpdated);
        return () => window.removeEventListener('user:updated', onUserUpdated);
    }, [isAdmin]);

    const avatarUrl = user?.avatar_url || null;
    // Chỉ ADMIN được vào trang duyệt phiếu NPI (R&D PM Confirm)
    // R&D PM Confirm: chỉ PM (role_id = 2) và Admin (role_id = 1) được duyệt phiếu NPI.

    const handleLogout = () => {
        logout();
        navigate('/login');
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
                { label: 'Lịch sử cấp liệu', to: '/warehouse/stocktake', icon: ClipboardCheck },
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
            { label: t('header.adminBanners', { defaultValue: 'Quản lý Banner' }), to: '/admin/banners', icon: Image },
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
        <header className={`main-header${isScrolled ? ' main-header--scrolled' : ''}`}>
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

                {/* User Search Bar */}
                <HeaderUserSearch placeholder={t('header.searchPlaceholder')} />

                {/* Notification Bell */}
                <NotificationBell />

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
                                    <span className="user-name">{user.full_name || user.email}</span>
                                    <span className="user-dept">{user.department || t('header.defaultDept')}</span>
                                </div>
                            </div>

                            {isProfileOpen && (
                                <div className="profile-popover" onMouseLeave={() => setIsProfileOpen(false)}>
                                    <div className="popover-header">
                                        <strong>{user.full_name || user.email}</strong>
                                        <span>{user.email}</span>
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
                                    <button
                                        className="popover-logout-btn popover-profile-btn"
                                        onClick={() => {
                                            setIsProfileOpen(false);
                                            navigate('/help');
                                        }}
                                    >
                                        <HelpCircle size={16} />
                                        <span>Hướng dẫn sử dụng</span>
                                    </button>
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