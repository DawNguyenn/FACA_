/**
 * Unified status/transaction-type label & tone mapper for Operations pages
 * (MyWorkspace, Analytics, SampleProfile) — eliminates raw DB enum strings.
 */
export function getOperationsStatusMeta(rawStatus, t) {
    const raw = String(rawStatus || '').trim();
    const key = raw.toUpperCase().replace(/[\s-]+/g, '_');

    switch (key) {
        case 'PENDING_WAREHOUSE':
            return {
                label: t('workspace.stagePendingWarehouse', { defaultValue: 'Chờ kho cấp phát' }),
                tone: 'info',
            };
        case 'PENDING_PM':
            return {
                label: t('workspace.stagePendingPm', { defaultValue: 'Chờ PM duyệt' }),
                tone: 'warning',
            };
        case 'PENDING':
        case 'WAITING':
            return {
                label: t('workspace.stagePending', { defaultValue: 'Chờ xử lý' }),
                tone: 'warning',
            };
        case 'IN_PROGRESS':
        case 'PROCESSING':
        case 'ANALYZING':
            return {
                label: t('workspace.stageInProgress', { defaultValue: 'Đang xử lý' }),
                tone: 'info',
            };
        case 'APPROVED':
        case 'CONFIRMED':
            return {
                label: t('workspace.stageApproved', { defaultValue: 'Đã duyệt' }),
                tone: 'success',
            };
        case 'DELIVERED':
            return {
                label: t('samples.statusDelivered', { defaultValue: 'Đã bàn giao' }),
                tone: 'info',
            };
        case 'RECEIVED':
            return {
                label: t('samples.statusReceived', { defaultValue: 'Đã nhận mẫu' }),
                tone: 'success',
            };
        case 'COMPLETED':
        case 'DONE':
        case 'CLOSED':
            return {
                label: t('workspace.stageCompleted', { defaultValue: 'Hoàn tất' }),
                tone: 'success',
            };
        case 'REJECTED':
        case 'CANCELLED':
        case 'CANCELED':
            return {
                label: t('workspace.stageRejected', { defaultValue: 'Từ chối' }),
                tone: 'danger',
            };
        case 'INBOUND':
        case 'IMPORT':
        case 'IMPORT_EXCEL':
        case 'IN':
            return {
                label: t('samples.txInbound', { defaultValue: 'Nhập kho' }),
                tone: 'success',
            };
        case 'OUTBOUND':
        case 'ISSUE':
        case 'OUT':
            return {
                label: t('samples.txOutbound', { defaultValue: 'Xuất kho' }),
                tone: 'warning',
            };
        case 'RETURN':
        case 'RETURNED':
            return {
                label: t('samples.txReturn', { defaultValue: 'Trả mẫu' }),
                tone: 'info',
            };
        case 'PICKING':
            return {
                label: t('samples.txPicking', { defaultValue: 'Nhặt mẫu' }),
                tone: 'info',
            };
        case 'ADJUST':
        case 'ADJUSTMENT':
            return {
                label: t('samples.txAdjust', { defaultValue: 'Điều chỉnh' }),
                tone: 'neutral',
            };
        case 'OPEN':
        case '':
            return {
                label: t('workspace.stageOpen', { defaultValue: 'Đang mở' }),
                tone: 'info',
            };
        default:
            return { label: raw, tone: 'neutral' };
    }
}
