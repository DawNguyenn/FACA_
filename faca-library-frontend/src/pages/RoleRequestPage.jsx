import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, Send, Loader, CheckCircle2, Clock, Ban, Trash2, X } from 'lucide-react';
import { fetchCurrentUser } from '../services/authService';
import {
    fetchAvailableRoles,
    fetchMyRoleRequests,
    submitRoleRequest,
    deleteRoleRequest,
} from '../services/roleRequestService';
import { ROLE_NAME } from '../services/authUtils';
import { useToast } from '../hooks/useToast';
import '../styles/Pages.css';

const ROLE_NAMES = ROLE_NAME;

const RoleRequestPage = () => {
    const { t } = useTranslation();
    const toast = useToast();

    const [roles, setRoles] = useState([]);
    const [myRequests, setMyRequests] = useState([]);
    const [currentUser, setCurrentUser] = useState(null);
    const [selectedRole, setSelectedRole] = useState('');
    const [reason, setReason] = useState('');
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    // Xóa yêu cầu: id đang chờ xác nhận (bấm 2 bước tránh bấm nhầm) + id đang xóa
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [removingId, setRemovingId] = useState(null);

    useEffect(() => {
        const load = async () => {
            try {
                const [rolesRes, requestsRes] = await Promise.all([
                    fetchAvailableRoles(),
                    fetchMyRoleRequests(),
                ]);
                let me = null;
                try {
                    const meRes = await fetchCurrentUser();
                    me = meRes.data?.user || meRes.data;
                } catch { me = null; }

                setRoles(rolesRes.data.data || []);
                setMyRequests(requestsRes.data.data || []);
                setCurrentUser(me);
            } catch (err) {
                toast.error(err.message || t('pages.loadFail'));
            } finally {
                setLoading(false);
            }
        };
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!selectedRole) {
            toast.error('Vui lòng chọn vai trò mong muốn.');
            return;
        }
        setSending(true);
        try {
            await submitRoleRequest({ requested_role_id: selectedRole, reason });
            toast.success(t('pages.sentOk'));
            setSelectedRole('');
            setReason('');
            const res = await fetchMyRoleRequests();
            setMyRequests(res.data.data || []);
        } catch (err) {
            toast.error(err.response?.data?.message || err.message);
        } finally {
            setSending(false);
        }
    };

    // XÓA yêu cầu trong "Yêu cầu của tôi" — người dùng thường chỉ XÓA MỀM:
    // backend (DELETE /api/role-requests/:id) chỉ set hidden_by_user = 1 nên yêu cầu
    // mất ở góc nhìn của người dùng, còn quản trị viên vẫn thấy đầy đủ ở trang Admin
    // cho tới khi chính Admin xóa vĩnh viễn.
    const handleDelete = async (id) => {
        setRemovingId(id);
        try {
            const res = await deleteRoleRequest(id);
            setMyRequests((list) => list.filter((r) => r.request_id !== id));
            toast.success(res.data?.message || t('pages.deleteRequestOk'));
            // Đồng bộ lại Header (badge chờ duyệt) — không đổi với user thường,
            // nhưng đúng khi người thao tác là Admin (khi đó yêu cầu bị xóa thật).
            window.dispatchEvent(new Event('user:updated'));
        } catch (err) {
            toast.error(err.response?.data?.message || err.message);
        } finally {
            setRemovingId(null);
            setConfirmDeleteId(null);
        }
    };

    const statusLabel = (status) => {
        if (status === 'approved') return t('pages.statusApproved');
        if (status === 'rejected') return t('pages.statusRejected');
        return t('pages.statusPending');
    };

    if (loading) {
        return (
            <div className="role-page">
                <div className="issue-loading">
                    <Loader size={26} className="spin" />
                    <span>{t('common.loading')}</span>
                </div>
            </div>
        );
    }

    const currentRoleId = currentUser?.RoleId || currentUser?.RoleID || currentUser?.role_id;
    // Tên vai trò hiện tại: ưu tiên role_name do /auth/me trả (nguồn: dbo.roles),
    // sau đó tra trong danh sách roles của API, cuối cùng mới dùng map dự phòng.
    const currentRoleName =
        currentUser?.role_name ||
        roles.find((r) => String(r.id) === String(currentRoleId))?.name ||
        ROLE_NAMES[currentRoleId] ||
        currentRoleId ||
        '—';

    return (
        <div className="role-page">
            <h1 className="role-title">
                <ShieldCheck size={22} />
                <span>{t('pages.roleTitle')}</span>
            </h1>
            <p className="role-subtitle">{t('pages.roleSubtitle')}</p>

            {/* Form gửi yêu cầu */}
            <form className="role-form" onSubmit={handleSubmit}>
                <div className="role-field">
                    <label>{t('pages.currentRole')}</label>
                    <div className="role-current">{currentRoleName}</div>
                </div>

                <div className="role-field">
                    <label htmlFor="desired-role">{t('pages.desiredRole')}</label>
                    <select
                        id="desired-role"
                        value={selectedRole}
                        onChange={(e) => setSelectedRole(e.target.value)}
                        className="role-select"
                    >
                        <option value="">{t('pages.selectRole')}</option>
                        {roles
                            .filter((r) => String(r.id) !== String(currentRoleId))
                            .map((r) => (
                                <option key={r.id} value={r.id}>{r.name} (ID {r.id})</option>
                            ))}
                    </select>
                </div>

                <div className="role-field">
                    <label htmlFor="reason">{t('pages.reason')}</label>
                    <textarea
                        id="reason"
                        rows={3}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className="role-textarea"
                        placeholder={t('pages.reasonPlaceholder')}
                    />
                </div>

                <button type="submit" className="role-submit" disabled={sending}>
                    {sending ? <Loader size={16} className="spin" /> : <Send size={16} />}
                    <span>{sending ? t('pages.sending') : t('pages.send')}</span>
                </button>
            </form>

            {/* Yêu cầu của tôi */}
            <section className="role-requests-section">
                <h2 className="role-requests-title">
                    <CheckCircle2 size={18} />
                    <span>{t('pages.myRequests')}</span>
                </h2>

                {myRequests.length === 0 ? (
                    <p className="role-requests-empty">{t('pages.emptyRoleRequests')}</p>
                ) : (
                    <ul className="role-requests-list">
                        {myRequests.map((r) => (
                            <li key={r.request_id} className="role-request-item">
                                <div className="role-request-info">
                                    <strong>{r.requested_role}</strong>
                                    <span>{r.created_at || ''}</span>
                                </div>
                                <div className="role-request-actions">
                                    <span className={`role-request-status ${r.status}`}>
                                        {r.status === 'pending'
                                            ? <Clock size={14} />
                                            : r.status === 'approved'
                                                ? <CheckCircle2 size={14} />
                                                : <Ban size={14} />}
                                        {statusLabel(r.status)}
                                    </span>

                                    {/* Xóa yêu cầu — bấm 1: hiện xác nhận, bấm 2: xóa */}
                                    {confirmDeleteId === r.request_id ? (
                                        <span className="role-request-confirm">
                                            <button
                                                type="button"
                                                className="role-request-delete confirm"
                                                title={t('pages.deleteConfirm')}
                                                onClick={() => handleDelete(r.request_id)}
                                                disabled={removingId === r.request_id}
                                            >
                                                {removingId === r.request_id
                                                    ? <Loader size={14} className="spin" />
                                                    : <Trash2 size={14} />}
                                            </button>
                                            <button
                                                type="button"
                                                className="role-request-cancel"
                                                title={t('common.cancel')}
                                                onClick={() => setConfirmDeleteId(null)}
                                                disabled={removingId === r.request_id}
                                            >
                                                <X size={14} />
                                            </button>
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            className="role-request-delete"
                                            title={t('pages.deleteRequest')}
                                            onClick={() => setConfirmDeleteId(r.request_id)}
                                            disabled={removingId !== null}
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}

                {myRequests.length > 0 && (
                    <p className="role-requests-note">{t('pages.deleteRequestNote')}</p>
                )}
            </section>
        </div>
    );
};

export default RoleRequestPage;