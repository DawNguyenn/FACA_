import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import EnterpriseProfileView, {
    EnterpriseProfileSkeleton,
} from '../../components/profile/EnterpriseProfileView';
import { updateMyProfile } from '../../services/profileService';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';

const EMPLOYEE_CODE_REGEX = /^[A-Z]{2,4}\d{4,10}$/;

const EMPTY_FORM = {
    full_name: '',
    employee_code: '',
    department: '',
    avatar_url: '',
    cover_url: '',
};

const isValidEmployeeCode = (code) =>
    !code || EMPLOYEE_CODE_REGEX.test(code.trim().toUpperCase());

const extractEditableFields = (u = {}) => ({
    full_name: u.full_name || '',
    employee_code: u.employee_code || '',
    department: u.department || '',
    avatar_url: u.avatar_url || '',
    cover_url: u.cover_url || '',
});

const ProfilePage = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const { user: authUser, loading: authLoading, setAuthUser } = useAuth();

    const [isEditing, setIsEditing] = useState(false);
    const [formData, setFormData] = useState(() =>
        authUser ? extractEditableFields(authUser) : EMPTY_FORM,
    );
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!authUser || isEditing) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFormData(extractEditableFields(authUser));
    }, [authUser, isEditing]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: name === 'employee_code' ? value.toUpperCase() : value,
        }));
    };

    const handleCancel = () => {
        setFormData(authUser ? extractEditableFields(authUser) : EMPTY_FORM);
        setIsEditing(false);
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
            toast.error(
                t('register.employeeCodeInvalid') ||
                    'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534).',
            );
            return;
        }

        setSaving(true);
        try {
            // Không gửi trường `language` (ngôn ngữ được quản lý tập trung trên thanh Header)
            const payload = {
                full_name: trimmedName,
                employee_code: trimmedEmpCode || null,
                department: formData.department.trim(),
                avatar_url: formData.avatar_url.trim() || null,
                cover_url: formData.cover_url.trim() || null,
            };
            const updated = await updateMyProfile(payload);
            const merged = {
                full_name: updated.full_name ?? payload.full_name,
                employee_code: updated.employee_code ?? (trimmedEmpCode || ''),
                department: updated.department ?? payload.department,
                avatar_url: updated.avatar_url ?? (payload.avatar_url || ''),
                cover_url: updated.cover_url ?? (payload.cover_url || ''),
            };

            setFormData(merged);
            setAuthUser({ ...(authUser || {}), ...merged });
            setIsEditing(false);
            toast.success(t('profile.savedSuccess') || 'Đã lưu thay đổi thành công!');
        } catch (err) {
            toast.error(
                err?.response?.data?.message || t('profile.saveFailed') || 'Lỗi khi lưu.',
            );
        } finally {
            setSaving(false);
        }
    };

    if (authLoading && !authUser) {
        return <EnterpriseProfileSkeleton />;
    }

    return (
        <EnterpriseProfileView
            profile={authUser}
            isSelf
            canEdit
            allowInlineEdit
            isEditing={isEditing}
            saving={saving}
            formData={formData}
            onFormChange={handleChange}
            onStartEdit={() => setIsEditing(true)}
            onCancelEdit={handleCancel}
            onSaveEdit={handleSubmit}
        />
    );
};

export default ProfilePage;
