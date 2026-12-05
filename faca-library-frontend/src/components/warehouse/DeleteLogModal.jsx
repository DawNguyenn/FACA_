import { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import ModalShell from '../admin/ModalShell';
import { useToast } from '../common/ToastProvider';
import { deleteAuditLog } from '../../services/auditLogService';
import { ChangeDetail } from '../../components/Audit/AuditLogTable';
import { formatAuditDate, getActionMeta } from '../Audit/auditConfig';

/**
 * DeleteLogModal — modal xác nhận XÓA 1 bản ghi nhật ký (chỉ Admin).
 * Chỉ xóa DÒNG LOG — dữ liệu bảng staging KHÔNG bị ảnh hưởng.
 *
 * @param {{log: Object, onClose: Function, onDeleted: Function}} props
 *   onDeleted(message) — gọi sau khi xóa thành công (để refetch danh sách).
 */
export default function DeleteLogModal({ log, onClose, onDeleted }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const meta = getActionMeta(log.action_type);

    const handleConfirm = async () => {
        setBusy(true);
        try {
            // Use audit_id if available, otherwise fall back to record_id for logs that may not have audit_id (e.g., new dbo.InventoryLots logs)
            const logId = log.audit_id || log.record_id || '';
            const data = await deleteAuditLog(logId);
            toast.success(data?.message || 'Đã xóa bản ghi nhật ký.');
            if (onDeleted) onDeleted(data?.message);
        } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || 'Không xóa được nhật ký.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <ModalShell onClose={() => { if (!busy) onClose(); }}>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                    <Trash2 size={20} />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold text-slate-900">Xác nhận xóa nhật ký</h2>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
                        {log.table_name} · {log.record_id === '*' ? 'toàn bộ sheet' : `ID: ${log.record_id}`} · {formatAuditDate(log.changed_at)}
                    </p>
                </div>
            </div>

            {/* Cảnh báo trước khi xóa */}
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <p>
                    Bản ghi nhật ký này sẽ bị xóa vĩnh viễn và <strong>không thể khôi phục</strong> từ nhật ký nữa.
                    Dữ liệu trong bảng kho <strong>không bị ảnh hưởng</strong> (chỉ xóa lịch sử thao tác).
                    Hành động này chỉ dành cho Admin.
                </p>
            </div>

            {/* Preview nội dung log sẽ bị xóa */}
            <div className="mt-4">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Nội dung bản ghi sẽ bị xóa
                </p>
                <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                    <span className={`mb-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${meta.cls}`}>
                        {meta.label}
                    </span>
                    <ChangeDetail log={log} />
                </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={busy}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    Hủy
                </button>
                <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {busy ? (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    ) : (
                        <Trash2 className="h-4 w-4" />
                    )}
                    {busy ? 'Đang xóa…' : 'Xóa nhật ký'}
                </button>
            </div>
        </ModalShell>
    );
}