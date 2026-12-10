import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Search, User, X } from 'lucide-react';
import { getUsers } from '../../services/userService';
import { openCommandPalette } from '../common/CommandPalette';

const MAX_RESULTS = 8;
const DEBOUNCE_MS = 300;
const DIRECTORY_CACHE_TTL_MS = 60_000;

let cachedDirectory = null;
let cachedAt = 0;

/** Chuẩn hóa chuỗi tiếng Việt không dấu + chữ thường để tìm kiếm chính xác. */
function normalizeVietnamese(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .trim();
}

function getInitials(name, email) {
    const src = String(name || email || 'U').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
}

function matchesUser(user, normQuery) {
    if (!normQuery) return false;
    const email = String(user.email || '');
    const emailUser = email.split('@')[0] || '';
    const haystack = [
        user.full_name,
        user.employee_code,
        email,
        emailUser,
        user.department,
        user.role_name,
    ]
        .map(normalizeVietnamese)
        .join(' ');
    return haystack.includes(normQuery);
}

/**
 * HeaderUserSearch — Ô tìm kiếm người dùng toàn cục trên thanh Header:
 * - Debounce 300ms, tìm kiếm không phân biệt hoa thường & không dấu tiếng Việt.
 * - Hỗ trợ nút X xóa nhanh, điều hướng bàn phím (ArrowUp/ArrowDown/Enter/Esc), click outside.
 * - Khi chọn một người dùng (click hoặc Enter), điều hướng thẳng sang /users/:userId.
 */
export default function HeaderUserSearch({ placeholder }) {
    const navigate = useNavigate();

    const containerRef = useRef(null);
    const inputRef = useRef(null);

    const [query, setQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [directory, setDirectory] = useState(() => cachedDirectory || []);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);

    const ensureDirectoryLoaded = useCallback(async () => {
        const now = Date.now();
        if (cachedDirectory && now - cachedAt < DIRECTORY_CACHE_TTL_MS) {
            setDirectory(cachedDirectory);
            return;
        }
        setLoading(true);
        setError('');
        try {
            const list = await getUsers();
            cachedDirectory = Array.isArray(list) ? list : [];
            cachedAt = Date.now();
            setDirectory(cachedDirectory);
        } catch (err) {
            console.error('Lỗi tải danh sách người dùng cho tìm kiếm:', err);
            setError('Không thể tải danh sách người dùng.');
        } finally {
            setLoading(false);
        }
    }, []);

    // Debounce 300ms khi gõ từ khóa và tải danh sách người dùng nếu chưa có cache
    useEffect(() => {
        const trimmed = query.trim();
        const timer = setTimeout(() => {
            setDebouncedQuery(trimmed);
            if (trimmed) {
                ensureDirectoryLoaded();
            }
        }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [query, ensureDirectoryLoaded]);

    // Đóng dropdown khi click ra ngoài
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const results = useMemo(() => {
        const norm = normalizeVietnamese(debouncedQuery);
        if (!norm) return [];
        return directory.filter((u) => matchesUser(u, norm)).slice(0, MAX_RESULTS);
    }, [directory, debouncedQuery]);

    const safeActiveIndex =
        results.length > 0 ? Math.min(activeIndex, results.length - 1) : -1;

    const handleSelectUser = (target) => {
        if (!target?.user_id) return;
        setOpen(false);
        setQuery('');
        setDebouncedQuery('');
        setActiveIndex(0);
        inputRef.current?.blur();
        navigate(`/users/${target.user_id}`);
    };

    const handleClear = () => {
        setQuery('');
        setDebouncedQuery('');
        setActiveIndex(0);
        setOpen(false);
        inputRef.current?.focus();
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
            setOpen(false);
            inputRef.current?.blur();
            return;
        }
        if (!open && query.trim()) {
            setOpen(true);
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (results.length > 0) {
                setActiveIndex((prev) => (prev + 1) % results.length);
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (results.length > 0) {
                setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && safeActiveIndex >= 0 && results[safeActiveIndex]) {
                handleSelectUser(results[safeActiveIndex]);
            }
        }
    };

    const showDropdown = open && query.trim().length > 0;
    const isDebouncing = query.trim() !== debouncedQuery;

    return (
        <div className="header-search-form" ref={containerRef}>
            <Search size={16} className="search-icon" />
            <input
                ref={inputRef}
                type="text"
                className="search-input search-input--with-clear"
                placeholder={
                    placeholder ||
                    'Tìm kiếm người dùng (tên, mã nhân viên, email, bộ phận)...'
                }
                value={query}
                onFocus={() => {
                    if (query.trim()) setOpen(true);
                    ensureDirectoryLoaded();
                }}
                onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                    setOpen(true);
                }}
                onKeyDown={handleKeyDown}
                aria-label="Tìm kiếm người dùng"
                aria-expanded={showDropdown}
                aria-autocomplete="list"
                autoComplete="off"
            />

            {query ? (
                <button
                    type="button"
                    className="search-clear-btn"
                    onClick={handleClear}
                    aria-label="Xóa từ khóa tìm kiếm"
                    title="Xóa"
                >
                    <X size={14} />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={openCommandPalette}
                    title="Tìm kiếm toàn cục (Ctrl + K)"
                    style={{
                        position: 'absolute',
                        right: 8,
                        padding: '2px 6px',
                        borderRadius: 6,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#64748b',
                        fontSize: 10.5,
                        fontWeight: 600,
                        lineHeight: '14px',
                        cursor: 'pointer',
                    }}
                >
                    Ctrl+K
                </button>
            )}

            {showDropdown && (
                <div className="user-search-dropdown" role="listbox">
                    {loading || isDebouncing ? (
                        <div className="user-search-state">
                            <Loader2 size={16} className="loading-spinner" />
                            <span>Đang tìm kiếm người dùng...</span>
                        </div>
                    ) : error ? (
                        <div className="user-search-state user-search-state--error">
                            <span>{error}</span>
                        </div>
                    ) : results.length === 0 ? (
                        <div className="user-search-state">
                            <User size={16} />
                            <span>Không tìm thấy người dùng phù hợp</span>
                        </div>
                    ) : (
                        <>
                            <div className="user-search-header">
                                <span>Kết quả gợi ý ({results.length})</span>
                                <span className="user-search-hint">↑↓ chọn · Enter mở · Esc đóng</span>
                            </div>
                            {results.map((u, idx) => {
                                const isActive = idx === safeActiveIndex;
                                const displayName = u.full_name || u.email;
                                return (
                                    <button
                                        key={u.user_id}
                                        type="button"
                                        role="option"
                                        aria-selected={isActive}
                                        className={`user-search-item${isActive ? ' is-active' : ''}`}
                                        onMouseEnter={() => setActiveIndex(idx)}
                                        onClick={() => handleSelectUser(u)}
                                    >
                                        <div className="user-search-avatar">
                                            {u.avatar_url ? (
                                                <img
                                                    src={u.avatar_url}
                                                    alt={displayName}
                                                    className="avatar-img"
                                                />
                                            ) : (
                                                <span className="user-search-initials">
                                                    {getInitials(u.full_name, u.email)}
                                                </span>
                                            )}
                                        </div>
                                        <div className="user-search-info">
                                            <div className="user-search-name-row">
                                                <span className="user-search-name">
                                                    {displayName}
                                                </span>
                                                {u.employee_code && (
                                                    <span className="user-search-emp">
                                                        {u.employee_code}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="user-search-meta">
                                                <span className="user-search-email">
                                                    {u.email}
                                                </span>
                                                <div className="user-search-badges">
                                                    {u.department && (
                                                        <span className="user-search-badge user-search-badge--dept">
                                                            {u.department}
                                                        </span>
                                                    )}
                                                    {u.role_name && (
                                                        <span className="user-search-badge user-search-badge--role">
                                                            {u.role_name}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
