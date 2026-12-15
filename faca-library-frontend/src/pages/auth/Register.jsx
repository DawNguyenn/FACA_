import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, AlertCircle, Mail, User, Building, CheckCircle2, FileText, Database, IdCard } from 'lucide-react';
import lgLogo from '../../assets/images/lg.png';
import { register as registerRequest } from '../../services/authService';
import LanguageSwitcher from '../../components/common/LanguageSwitcher';
import PasswordInput from '../../components/common/PasswordInput';
import i18n from '../../i18n';
import '../../styles/Auth.css';

const Register = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [fullName, setFullName] = useState('');
    const [department, setDepartment] = useState('');
    const [employeeCode, setEmployeeCode] = useState('');

    // State lưu lỗi theo từng trường dữ liệu
    const [fieldErrors, setFieldErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [successMsg, setSuccessMsg] = useState(null);

    // Định dạng mã nhân viên như VH50534 hoặc KR50534
    const EMPLOYEE_CODE_REGEX = /^[A-Z]{2,4}[0-9]{4,10}$/;

    // Hàm kiểm tra lỗi riêng của trang web
    const validateForm = () => {
        const errors = {};
        const normalizedEmpCode = employeeCode.trim().toUpperCase();

        if (!fullName.trim()) {
            errors.fullName = t('register.fullNameRequired');
        }

        if (!normalizedEmpCode) {
            errors.employeeCode = t('register.employeeCodeRequired', {
                defaultValue: 'Vui lòng nhập mã nhân viên.'
            });
        } else if (!EMPLOYEE_CODE_REGEX.test(normalizedEmpCode)) {
            errors.employeeCode = t('register.employeeCodeInvalid', {
                defaultValue: 'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534).'
            });
        }

        if (!email.trim()) {
            errors.email = t('register.emailRequired');
        } else if (!/\S+@\S+\.\S+/.test(email)) {
            errors.email = t('register.emailInvalid');
        } else if (!/^[^\s@]+@lginnotek\.com$/i.test(email.trim())) {
            errors.email = t('register.emailInternalOnly');
        }

        // Regex kiểm tra: Tối thiểu 8 ký tự, ít nhất 1 chữ hoa, 1 số và 1 ký tự đặc biệt
        const passwordRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

        if (!password) {
            errors.password = t('register.passwordRequired');
        } else if (password.length < 8) {
            errors.password = t('register.passwordMinLength');
        } else if (!passwordRegex.test(password)) {
            errors.password = t('register.passwordPattern');
        }

        setFieldErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const handleRegister = async (e) => {
        e.preventDefault();
        setError(null);
        setSuccessMsg(null);

        // Chạy hàm kiểm tra trước khi gửi
        if (!validateForm()) {
            return;
        }

        // Chuẩn hóa dữ liệu trước khi gửi
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedEmployeeCode = employeeCode.trim().toUpperCase();

        setLoading(true);

        try {
            const res = await registerRequest({
                email: normalizedEmail,
                password,
                full_name: fullName.trim(),
                department: department.trim(),
                employee_code: normalizedEmployeeCode,
                // Gửi kèm ngôn ngữ đang chọn để backend lưu vào cột language của user mới
                language: localStorage.getItem('app_language') || i18n.language || 'vi',
            });

            if (res.data.success) {
                setSuccessMsg(t('register.success'));
                setEmail('');
                setPassword('');
                setFullName('');
                setDepartment('');
                setEmployeeCode('');
                setFieldErrors({});

                setTimeout(() => {
                    navigate('/login');
                }, 2000);
            }
        } catch (err) {
            console.error("Lỗi đăng ký:", err);
            setError(err.response?.data?.message || t('register.failed'));
        } finally {
            setLoading(false);
        }
    };

    const handleInputChange = (setter, fieldName) => (e) => {
        setter(e.target.value);
        if (fieldErrors[fieldName]) {
            setFieldErrors(prev => ({ ...prev, [fieldName]: null }));
        }
    };

    return (
        <div className="auth-split-wrapper">
            {/* Chuyển đổi ngôn ngữ: góc trên phải */}
            <LanguageSwitcher />
            <div className="auth-hero-panel">
                <div className="hero-overlay"></div>
                <div className="hero-content">
                    <div className="hero-brand">
                        <img
                            src={lgLogo}
                            alt="FACTS Logo"
                            className="h-11 w-11 shrink-0 object-contain"
                        />
                        <div>
                            <h2>FACTS</h2>
                            <p>Failure Analysis & Component Tracking System </p>
                        </div>
                    </div>

                    <h1 className="hero-title">
                        FACA & Inventory <br /> Management System
                    </h1>
                    <p className="hero-description">
                        {t('register.heroDescription')}
                    </p>

                    <div className="hero-features">
                        <div className="feature-item">
                            <Database size={20} className="feature-icon" />
                            <span>{t('auth.feature1')}</span>
                        </div>
                        <div className="feature-item">
                            <FileText size={20} className="feature-icon" />
                            <span>{t('auth.feature2')}</span>
                        </div>
                        <div className="feature-item">
                            <CheckCircle2 size={20} className="feature-icon" />
                            <span>{t('auth.feature3')}</span>
                        </div>
                    </div>

                    <div className="hero-footer-note">
                        © 2026 LG Innotek Vietnam Hải Phòng. All Rights Reserved.
                    </div>
                </div>
            </div>

            <div className="auth-form-panel">
                <div className="auth-card">
                    <div className="auth-header">
                        <div className="auth-icon-badge">
                            <img
                                src={lgLogo}
                                alt="FACTS Logo"
                                className="h-9 w-9 object-contain"
                            />
                        </div>
                        <h1 className="auth-title">FACTS</h1>
                        <span className="auth-company-tag">{t('register.companyTag')}</span>
                    </div>

                    <div className="auth-tab-container">
                        <button className="auth-tab-btn" onClick={() => navigate('/login')}>
                            {t('auth.tabLogin')}
                        </button>
                        <button className="auth-tab-btn active">{t('auth.tabRegister')}</button>
                    </div>

                    {error && (
                        <div className="auth-error-message">
                            <AlertCircle size={18} style={{ marginRight: 8, flexShrink: 0 }} />
                            <span>{error}</span>
                        </div>
                    )}
                    {successMsg && (
                        <div className="auth-success-message">
                            <ShieldCheck size={18} style={{ marginRight: 8, flexShrink: 0 }} />
                            <span>{successMsg}</span>
                        </div>
                    )}

                    <div className="auth-form-container">
                        {/* Thêm noValidate để tắt tooltip mặc định của trình duyệt */}
                        <form onSubmit={handleRegister} className="auth-form" noValidate>
                            <div className="auth-field-block">
                                <div className={`auth-input-group ${fieldErrors.fullName ? 'input-has-error' : ''}`}>
                                    <User size={18} color={fieldErrors.fullName ? '#c00000' : '#777'} className="auth-input-icon" />
                                    <input
                                        type="text"
                                        placeholder={t('register.fullNamePlaceholder')}
                                        value={fullName}
                                        onChange={handleInputChange(setFullName, 'fullName')}
                                        className="auth-input"
                                    />
                                </div>
                                {fieldErrors.fullName && <span className="custom-field-error">{fieldErrors.fullName}</span>}
                            </div>

                            <div className="auth-field-block">
                                <div className={`auth-input-group ${fieldErrors.employeeCode ? 'input-has-error' : ''}`}>
                                    <IdCard size={18} color={fieldErrors.employeeCode ? '#c00000' : '#777'} className="auth-input-icon" />
                                    <input
                                        type="text"
                                        maxLength={14}
                                        placeholder={t('register.employeeCodePlaceholder', {
                                            defaultValue: 'Mã nhân viên (VD: VH50534, KR50534)'
                                        })}
                                        value={employeeCode}
                                        onChange={handleInputChange(setEmployeeCode, 'employeeCode')}
                                        className="auth-input"
                                    />
                                </div>
                                {fieldErrors.employeeCode && <span className="custom-field-error">{fieldErrors.employeeCode}</span>}
                            </div>

                            <div className="auth-field-block">
                                <div className={`auth-input-group ${fieldErrors.email ? 'input-has-error' : ''}`}>
                                    <Mail size={18} color={fieldErrors.email ? '#c00000' : '#777'} className="auth-input-icon" />
                                    <input
                                        type="email"
                                        placeholder={t('register.emailPlaceholder')}
                                        value={email}
                                        onChange={handleInputChange(setEmail, 'email')}
                                        className="auth-input"
                                    />
                                </div>
                                {fieldErrors.email && <span className="custom-field-error">{fieldErrors.email}</span>}
                            </div>

                            <div className="auth-field-block">
                                <div className="auth-input-group">
                                    <Building size={18} color="#777" className="auth-input-icon" />
                                    <input
                                        type="text"
                                        placeholder={t('register.departmentPlaceholder')}
                                        value={department}
                                        onChange={(e) => setDepartment(e.target.value)}
                                        className="auth-input"
                                    />
                                </div>
                            </div>

                            <div className="auth-field-block">
                                {/* Ô mật khẩu có nút hiện/ẩn (con mắt) */}
                                <PasswordInput
                                    value={password}
                                    onChange={handleInputChange(setPassword, 'password')}
                                    placeholder={t('register.passwordPlaceholder')}
                                    hasError={!!fieldErrors.password}
                                    autoComplete="new-password"
                                />
                                {fieldErrors.password && <span className="custom-field-error">{fieldErrors.password}</span>}
                            </div>

                            <button type="submit" disabled={loading} className="auth-submit-btn">
                                {loading ? t('register.processing') : t('register.submit')}
                            </button>
                        </form>
                    </div>

                    <div className="auth-footer">
                        <ShieldCheck size={16} color="#28a745" style={{ marginRight: 6 }} />
                        <span>{t('auth.internalSecurity')}</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Register;