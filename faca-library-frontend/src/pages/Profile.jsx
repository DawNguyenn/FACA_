import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Save, Loader, User, Pencil, Link, ShieldCheck, IdCard } from 'lucide-react';
import { getMyProfile, updateMyProfile } from '../services/profileService';
import { useToast } from '../hooks/useToast';
import { LANGUAGES } from '../i18n';
import i18n from '../i18n';
import '../styles/Profile.css';

const EMPLOYEE_CODE_REGEX = /^[A-Z]{2}\d{4,6}$/;
const FALLBACK_ROLE_NAMES = {
    1: 'Admin',
    2: 'Staff',
    3: 'Engineer',
    4: 'WareHouse',
    5: 'QA',
    6: 'User',
};
const EMPTY_FORM = {
    full_name: '',
    employee_code: '',
    department: '',
    avatar_url: '',
    language: 'vi',
};

const applyLanguage = (code) => {
    if (!code) return;
    if (code !== i18n.language && LANGUAGES.some((l) => l.code === code)) {
        i18n.changeLanguage(code);
    }
    localStorage.setItem('app_language', code);
    localStorage.setItem('language', code);
};

const isValidUrl = (str) => {
    try {
        new URL(str);
        return true;
    } catch {
        return false;
    }
};

const isValidEmployeeCode = (code) => !code || EMPLOYEE_CODE_REGEX.test(code.trim().toUpperCase());

const pickRole = (u = {}) => {
    const rawId = u.role_id ?? u.RoleId ?? u.roleId ?? u.RoleID ?? null;
    const id = rawId === null || rawId === undefined || rawId === '' ? null : Number(rawId);
    const roleId = Number.isNaN(id) ? null : id;
    const name = u.role_name || u.RoleName || u.roleName || FALLBACK_ROLE_NAMES[roleId] || '';
    return { id: roleId, name, description: u.role_description || u.RoleDescription || '' };
};

const extractProfileData = (u = {}) => ({
    full_name: u.full_name || u.fullName || u.FullName || '',
    employee_code: u.employee_code || u.employeeCode || u.EmployeeCode || '',
    department: u.department || u.Department || '',
    avatar_url: u.avatar_url || u.AvatarUrl || u.avatarUrl || '',
    language: u.language || u.Language || 'vi',
});

const syncCachedUser = (patch) => {
    try {
        const cached = localStorage.getItem('user');
        if (cached) {
            localStorage.setItem('user', JSON.stringify({ ...JSON.parse(cached), ...patch }));
        }
    } catch {
        // Ignore invalid JSON in localStorage
    }
};

const ProfilePage = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const [isEditing, setIsEditing] = useState(false);
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [original, setOriginal] = useState(EMPTY_FORM);
    const [userRole, setUserRole] = useState({ id: null, name: '', description: '' });
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const previewUrl = useMemo(
        () => (formData.avatar_url && isValidUrl(formData.avatar_url) ? formData.avatar_url : null),
        [formData.avatar_url],
    );

    const applyUserState = (user, setOrig = false) => {
        const data = extractProfileData(user);
        setFormData(data);
        if (setOrig) setOriginal(data);
        setUserRole(pickRole(user));
        applyLanguage(data.language);
        return data;
    };

    useEffect(() => {
        const loadProfile = async () => {
            try {
                applyUserState(await getMyProfile(), true);
            } catch {
                const cached = localStorage.getItem('user');
                if (cached) {
                    try {
                        applyUserState(JSON.parse(cached), false);
                    } catch {
        // Ignore invalid JSON in localStorage
    }
                }
                toast.error(t('profile.loadFailed') || 'Không thể tải thông tin.');
            } finally {
                setLoading(false);
            }
        };
        loadProfile();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleCancel = () => {
        setFormData({ ...original });
        applyLanguage(original.language);
        setIsEditing(false);
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: name === 'employee_code' ? value.toUpperCase() : value,
        }));
    };

    const handleLanguageChange = (e) => {
        const value = e.target.value;
        setFormData((prev) => ({ ...prev, language: value }));
        applyLanguage(value);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmedName = formData.full_name.trim();
        const trimmedEmpCode = formData.employee_code.trim().toUpperCase();

        if (!trimmedName) {
            toast.error(t('register.fullNameRequired') || 'Họ và tên không được để trống.');
            return;
        }
        if (!isValidEmployeeCode(trimmedEmpCode)) {
            toast.error(t('register.employeeCodeInvalid') || 'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534)');
            return;
        }

        setSaving(true);
        try {
            const payload = {
                full_name: trimmedName,
                employee_code: trimmedEmpCode || null,
                department: formData.department.trim(),
                avatar_url: formData.avatar_url.trim() || null,
                language: formData.language,
            };
            const updated = await updateMyProfile(payload);
            const merged = {
                ...payload,
                full_name: updated.full_name ?? updated.FullName ?? payload.full_name,
                employee_code: updated.employee_code ?? updated.EmployeeCode ?? (trimmedEmpCode || ''),
                department: updated.department ?? updated.Department ?? payload.department,
                avatar_url: updated.avatar_url ?? updated.AvatarUrl ?? (payload.avatar_url || ''),
                language: updated.language ?? updated.Language ?? payload.language,
            };

            setFormData(merged);
            setOriginal(merged);
            syncCachedUser(merged);
            // Đồng bộ Header và các thành phần khác đang lắng nghe user:updated
            // để hiển thị đúng employee_code mới sau khi lưu (tránh mất khi F5).
            window.dispatchEvent(new Event('user:updated'));

            const nextRole = pickRole(updated);
            if (nextRole.name) setUserRole(nextRole);

            setIsEditing(false);
            toast.success(t('profile.savedSuccess') || 'Đã lưu thay đổi thành công!');
        } catch (err) {
            toast.error(err?.response?.data?.message || t('profile.saveFailed') || 'Lỗi khi lưu.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="profile-loading">
                <Loader size={32} className="profile-spinner" />
                <p>{t('profile.loadingProfile') || t('common.loading') || 'Đang tải...'}</p>
            </div>
        );
    }

    const noData = t('profile.noData') || '—';
    const isUnchanged = Object.keys(EMPTY_FORM).every((k) => formData[k] === original[k]);

    return (
        <div className="profile-container">
            <div className="profile-card">
                <h2 className="profile-title">{t('profile.title') || 'Hồ sơ cá nhân'}</h2>

                {isEditing ? (
                    <form onSubmit={handleSubmit} className="profile-form">
                        <div className="profile-avatar-section">
                            <div className="profile-avatar-input-group">
                                <label htmlFor="avatar_url" className="profile-avatar-label">
                                    <Link size={14} />
                                    {t('profile.avatarUrl') || 'URL ảnh đại diện'}
                                </label>
                                <input
                                    type="url"
                                    id="avatar_url"
                                    name="avatar_url"
                                    value={formData.avatar_url}
                                    onChange={handleChange}
                                    placeholder="https://example.com/avatar.jpg"
                                    className="profile-input profile-avatar-input"
                                    disabled={saving}
                                />
                                <small className="profile-input-hint">
                                    {t('profile.avatarUrlHint') || 'Nhập URL ảnh trực tiếp'}
                                </small>
                            </div>
                        </div>

                        <div className="profile-form-fields">
                            <div className="profile-form-group">
                                <label htmlFor="full_name" className="profile-label">{t('profile.fullName')}</label>
                                <input
                                    type="text"
                                    id="full_name"
                                    name="full_name"
                                    value={formData.full_name}
                                    onChange={handleChange}
                                    className="profile-input"
                                    placeholder={t('profile.fullNamePlaceholder') || 'Nhập họ và tên hiển thị'}
                                    disabled={saving}
                                    required
                                />
                            </div>

                            <div className="profile-form-group">
                                <label htmlFor="employee_code" className="profile-label">
                                    {t('profile.employeeCode') || 'Mã nhân viên'}
                                </label>
                                <input
                                    type="text"
                                    id="employee_code"
                                    name="employee_code"
                                    value={formData.employee_code}
                                    onChange={handleChange}
                                    className="profile-input"
                                    placeholder={t('profile.employeeCodePlaceholder') || 'Nhập mã nhân viên (VD: VH50534, KR50534)'}
                                    maxLength={20}
                                    disabled={saving}
                                />
                            </div>

                            <div className="profile-form-group">
                                <label htmlFor="department" className="profile-label">{t('profile.department')}</label>
                                <input
                                    type="text"
                                    id="department"
                                    name="department"
                                    value={formData.department}
                                    onChange={handleChange}
                                    className="profile-input"
                                    placeholder={t('profile.departmentPlaceholder') || 'Nhập bộ phận (VD: Camera PE, IT...)'}
                                    disabled={saving}
                                />
                            </div>

                            <div className="profile-form-group">
                                <span className="profile-label">{t('profile.role') || 'Vai trò'}</span>
                                <div className="profile-role-readonly">
                                    <span className="profile-role-badge">
                                        <ShieldCheck size={14} />
                                        {userRole.name || noData}
                                    </span>
                                    {userRole.description && (
                                        <span className="profile-role-desc">{userRole.description}</span>
                                    )}
                                </div>
                                <small className="profile-input-hint">
                                    {t('profile.roleHint') || 'Vai trò do Admin cấp. Gửi yêu cầu cấp quyền nếu cần thay đổi.'}
                                </small>
                            </div>

                            <div className="profile-form-group">
                                <label htmlFor="language" className="profile-label">{t('profile.language')}</label>
                                <div className="profile-language-select">
                                    <select
                                        id="language"
                                        name="language"
                                        value={formData.language}
                                        onChange={handleLanguageChange}
                                        className="profile-select"
                                        disabled={saving}
                                    >
                                        {LANGUAGES.map((lang) => (
                                            <option key={lang.code} value={lang.code}>
                                                {lang.flag} {lang.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="profile-actions">
                            <button type="button" className="profile-cancel-btn" onClick={handleCancel} disabled={saving}>
                                {t('common.cancel') || 'Hủy'}
                            </button>
                            <button type="submit" className="profile-save-btn" disabled={saving || isUnchanged}>
                                {saving ? <Loader size={16} className="profile-spinner" /> : <Save size={16} />}
                                <span>{saving ? t('common.saving') : t('common.save')}</span>
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="profile-view">
                        <div className="profile-view-avatar">
                            {previewUrl ? (
                                <img src={previewUrl} alt="Ảnh đại diện" className="profile-avatar-img" />
                            ) : (
                                <div className="profile-avatar-placeholder">
                                    <User size={48} color="#c00000" />
                                </div>
                            )}
                        </div>

                        <div className="profile-view-fields">
                            <div className="profile-view-row">
                                <span className="profile-view-label">{t('profile.fullName')}</span>
                                <p className="profile-view-value">{formData.full_name || noData}</p>
                            </div>
                            <div className="profile-view-row">
                                <span className="profile-view-label">{t('profile.employeeCode') || 'Mã nhân viên'}</span>
                                <p className="profile-view-value">
                                    {formData.employee_code ? (
                                        <span className="profile-emp-code">
                                            <IdCard size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                                            {formData.employee_code}
                                        </span>
                                    ) : (
                                        noData
                                    )}
                                </p>
                            </div>
                            <div className="profile-view-row">
                                <span className="profile-view-label">{t('profile.role') || 'Vai trò'}</span>
                                <p className="profile-view-value">
                                    <span className="profile-role-badge">
                                        <ShieldCheck size={14} />
                                        {userRole.name || noData}
                                    </span>
                                </p>
                            </div>
                            <div className="profile-view-row">
                                <span className="profile-view-label">{t('profile.department')}</span>
                                <p className="profile-view-value">{formData.department || noData}</p>
                            </div>
                        </div>

                        <div className="profile-actions profile-actions-center">
                            <button type="button" className="profile-edit-btn" onClick={() => setIsEditing(true)}>
                                <Pencil size={16} />
                                <span>{t('common.edit')}</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ProfilePage;