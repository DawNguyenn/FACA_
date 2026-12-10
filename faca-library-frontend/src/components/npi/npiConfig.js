export const IQC_RESULT_OPTIONS = ['PASS', 'FAIL', 'HOLD', 'PENDING', 'WAIVED'];

export const UNIT_OPTIONS = ['EA', 'PCS', 'SET', 'ROLL', 'PACK', 'LOT', 'KG', 'G'];

const KNOWN_MODELS = ['PSM', 'PDX', 'ATW', 'BOS', 'CHS', 'CLO', 'RENO', 'SBN', 'SC_A'];

/**
 * Giai ma ten Model an toan cho 1 dong vat tu NPI (ho tro du lieu cu chua co cot ModelName).
 * Uu tien ModelName/Model tu DB -> suy ra tu tien to ModelConfigName/Config -> fallback '-'.
 */
export const resolveLineModel = (line) => {
    if (!line) return '-';
    const direct = String(line.ModelName ?? line.Model ?? line.modelName ?? line.model ?? '').trim();
    if (direct) return direct;

    const candidate = String(line.ModelConfigName ?? line.Config ?? '').toUpperCase().trim();
    if (candidate) {
        for (const m of KNOWN_MODELS) {
            if (
                candidate === m ||
                candidate.startsWith(`${m}_`) ||
                candidate.startsWith(`${m}-`) ||
                candidate.startsWith(`${m} `) ||
                candidate.includes(`-${m}-`) ||
                candidate.includes(`_${m}_`)
            ) {
                return m;
            }
        }
    }
    return '-';
};

/**
 * Tinh tong so luong (Total Quantity) theo tung don vi (Unit) khi danh sach co >= 2 dong.
 * - Chi hien thi khi lines.length >= 2 (show: true).
 * - Ep kieu an toan: bo qua o trong / NaN / so <= 0; lam tron 4 chu so thap phan tranh loi float.
 * - Nhom theo Unit: cung 1 Unit -> "5 EA"; nhieu Unit khac nhau -> "10 EA, 2 ROLL".
 */
export const summarizeNpiQuantities = (lines = []) => {
    const list = Array.isArray(lines) ? lines : [];
    const lineCount = list.length;
    if (lineCount < 2) {
        return { show: false, lineCount, totalQty: 0, byUnit: [], label: '' };
    }

    const unitMap = new Map();
    let totalQty = 0;

    for (const item of list) {
        const rawQty = item?.quantity ?? item?.Quantity;
        const parsed = Number(rawQty);
        const safeQty = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        const unit = String(item?.unit ?? item?.Unit ?? 'EA').trim().toUpperCase() || 'EA';

        totalQty += safeQty;
        unitMap.set(unit, (unitMap.get(unit) || 0) + safeQty);
    }

    const formatQty = (val) => (Math.round(val * 10000) / 10000).toLocaleString('vi-VN');

    const byUnit = Array.from(unitMap.entries()).map(([unit, total]) => {
        const rounded = Math.round(total * 10000) / 10000;
        return { unit, total: rounded, text: `${formatQty(rounded)} ${unit}` };
    });

    return {
        show: true,
        lineCount,
        totalQty: Math.round(totalQty * 10000) / 10000,
        byUnit,
        label: byUnit.map((u) => u.text).join(', '),
    };
};

export const NPI_PM_STATUS_BADGE = {
    PENDING_PM: { text: 'Chờ PM duyệt', badgeStatus: 'processing' },
    PENDING_WAREHOUSE: { text: 'PM đã đồng ý · Chờ kho', badgeStatus: 'processing' },
    COMPLETED: { text: 'PM đã đồng ý · Hoàn tất', badgeStatus: 'success' },
    REJECTED: { text: 'PM đã từ chối', badgeStatus: 'error' },
};

export const NPI_WH_STATUS_BADGE = {
    PENDING_PM: { text: 'Chờ PM duyệt', badgeStatus: 'warning' },
    PENDING_WAREHOUSE: { text: 'PM đã duyệt · Chờ kho xuất', badgeStatus: 'processing' },
    COMPLETED: { text: 'Đã xuất kho · Hoàn tất', badgeStatus: 'success' },
    REJECTED: { text: 'Từ chối', badgeStatus: 'error' },
};

export const NPI_LINE_COLUMNS = [
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55, align: 'center' },
    {
        title: 'Model',
        dataIndex: 'ModelName',
        key: 'ModelName',
        width: 95,
        render: (_, r) => resolveLineModel(r),
    },
    {
        title: 'Model-Config',
        dataIndex: 'ModelConfigName',
        key: 'ModelConfigName',
        width: 145,
        render: (v) => v || '-',
    },
    {
        title: 'Vật tư / Mô tả',
        dataIndex: 'MaterialDescription',
        key: 'MaterialDescription',
        width: 210,
        render: (v, r) => v || r.MaterialID || '-',
    },
    {
        title: 'LG PartNo',
        dataIndex: 'LG_PartNo',
        key: 'LG_PartNo',
        width: 125,
        render: (v) => v || '-',
    },
    { title: 'Config', dataIndex: 'Config', key: 'Config', width: 100, render: (v) => v || '-' },
    { title: 'Mã Lô (LotID)', dataIndex: 'LotID', key: 'LotID', width: 120, render: (v) => v || '-' },
    { title: 'Số lượng', dataIndex: 'Quantity', key: 'Quantity', width: 90, align: 'right' },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 70, align: 'center' },
    {
        title: 'Kết quả IQC',
        dataIndex: 'IQC_Result',
        key: 'IQC_Result',
        width: 100,
        align: 'center',
        render: (v) => v || '-',
    },
];
