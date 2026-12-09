export const IQC_RESULT_OPTIONS = ['PASS', 'FAIL', 'HOLD', 'PENDING', 'WAIVED'];

export const UNIT_OPTIONS = ['EA', 'PCS', 'SET', 'ROLL', 'PACK', 'LOT', 'KG', 'G'];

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
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55 },
    {
        title: 'Model-Config',
        dataIndex: 'ModelConfigName',
        key: 'ModelConfigName',
        width: 140,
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
        width: 120,
        render: (v) => v || '-',
    },
    { title: 'Config', dataIndex: 'Config', key: 'Config', width: 100, render: (v) => v || '-' },
    { title: 'Mã Lô (LotID)', dataIndex: 'LotID', key: 'LotID', width: 120, render: (v) => v || '-' },
    { title: 'Số lượng', dataIndex: 'Quantity', key: 'Quantity', width: 95 },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 75 },
    {
        title: 'Kết quả IQC',
        dataIndex: 'IQC_Result',
        key: 'IQC_Result',
        width: 105,
        render: (v) => v || '-',
    },
];
