/**
 * Cấu hình hiển thị dùng chung cho trang "Quản lý Lab" (/lab-management).
 * Tách riêng file .js (không phải .jsx) để trang & component con dùng chung
 * mà không vi phạm rule react-refresh (file component chỉ export component).
 *
 * Lab TÁI SỬ DỤNG backend Warehouse: mỗi sheet Lab là 1 SourceKey tiền tố "lab_"
 * đã đăng ký trong dbo.Staging_Sources -> dùng chung toàn bộ API CRUD của
 * stagingDataController (GET/PUT/POST/DELETE /warehouse/:source, bulk-save,
 * distinct, thêm/xoá cột). Không cần API riêng cho Lab.
 */

import { formatDateOnly, cleanDisplayText } from '../../utils/formatters';

// 13 sheet Lab mặc định (dùng khi backend chưa kịp phản hồi GET /warehouse/sources).
// SourceKey khớp với migration sql/create_lab_tables.sql.
export const LAB_FALLBACK_SOURCES = [
    { key: 'lab_chs_y26', label: 'CHS Y26', table: 'Lab_CHS_Y26' },
    { key: 'lab_reno_y26', label: 'RENO Y26', table: 'Lab_RENO_Y26' },
    { key: 'lab_bos_y26', label: 'BOS Y26', table: 'Lab_BOS_Y26' },
    { key: 'lab_atw_y26', label: 'ATW Y26', table: 'Lab_ATW_Y26' },
    { key: 'lab_pdx_y26', label: 'PDX Y26', table: 'Lab_PDX_Y26' },
    { key: 'lab_sbn_y27', label: 'SBN Y27', table: 'Lab_SBN_Y27' },
    { key: 'lab_pdx_y27', label: 'PDX Y27', table: 'Lab_PDX_Y27' },
    { key: 'lab_chs_y_y27', label: 'CHS-Y Y27', table: 'Lab_CHS_Y_Y27' },
    { key: 'lab_sc_a_y27', label: 'SC-A Y27', table: 'Lab_SC_A_Y27' },
    { key: 'lab_clo_y27', label: 'CLO Y27', table: 'Lab_CLO_Y27' },
    { key: 'lab_psm_y27', label: 'PSM Y27', table: 'Lab_PSM_Y27' },
    { key: 'lab_reno_y27', label: 'RENO Y27', table: 'Lab_RENO_Y27' },
    { key: 'lab_pdx_extra', label: 'PDX thừa', table: 'Lab_PDX_Extra' },
];

// Ghi đè nhãn chuẩn cho các sheet Lab — ưu tiên hiển thị đúng tiếng Việt
// dù backend (dbo.Staging_Sources) đang lưu mojibake, vd "PDX thá»«a".
export const LAB_LABEL_OVERRIDES = {
    lab_pdx_extra: 'PDX thừa',
};

/**
 * Sửa nhãn Lab bị lỗi font (mojibake UTF-8 bị đọc nhầm thành latin1,
 * vd "PDX thá»«a" -> "PDX thừa").
 * @param {string} label — nhãn gốc (backend hoặc fallback)
 * @param {string} key — SourceKey để tra bảng ghi đè
 * @returns {string} nhãn đã chuẩn hoá
 */
export const sanitizeLabLabel = (label, key) => {
    if (key && LAB_LABEL_OVERRIDES[key]) return LAB_LABEL_OVERRIDES[key];
    const s = String(label ?? '');
    if (!s) return s;
    // Chỉ thử giải mã khi có dấu hiệu mojibake latin1 (á, », «, Ã, ¨, ...).
    if (!/[Ã¡»«¨©ª®Þßâêîôû]/u.test(s)) return s;
    try {
        const bytes = Uint8Array.from([...s].map((ch) => ch.charCodeAt(0) & 0xff));
        const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        if (!decoded || decoded.includes('�')) return LAB_LABEL_OVERRIDES[key] || s;
        return decoded;
    } catch {
        return LAB_LABEL_OVERRIDES[key] || s;
    }
};

/** Chuẩn hoá cả danh sách sources Lab (label backend -> tiếng Việt đúng). */
export const sanitizeLabSources = (list = []) =>
    (Array.isArray(list) ? list : []).map((s) =>
        s ? { ...s, label: sanitizeLabLabel(s.label, s.key) } : s,
    );

// Tiền tố nhận diện nguồn Lab (để tách khỏi Warehouse khi đọc /warehouse/sources).
export const LAB_KEY_PREFIX = 'lab_';

/** Một SourceKey có phải sheet Lab không? */
export const isLabSource = (key) => String(key || '').startsWith(LAB_KEY_PREFIX);

// Từ điển nhãn 18 cột chuẩn của Lab (tên cột SQL -> nhãn tiếng Việt hiển thị).
export const LAB_COLUMN_LABELS = {
    STT: 'STT',
    Sample_Type: 'Loại mẫu',
    Model: 'Model',
    Barcode: 'Barcode',
    VCM_ID: 'VCM ID',
    Config: 'Config',
    Process_Stage: 'Công đoạn',
    Failure_Type: 'Loại lỗi',
    Error_No: 'No.',
    Received_Date: 'Ngày nhận',
    Receiver: 'Người nhận',
    Analysis_Status: 'Tình trạng phân tích',
    DRI_FA: 'DRI FA',
    Delivery_Date: 'Ngày giao mẫu',
    Time_Hour: 'Giờ',
    Current_Symptom: 'Hiện trạng lỗi',
    Return_Date: 'Ngày trả về',
    Note: 'Ghi chú',
};

// 18 cột chuẩn của Lab (đúng thứ tự) — dùng để đối chiếu/nhãn cột mới.
export const LAB_COLUMNS = Object.keys(LAB_COLUMN_LABELS);

// Các cột kiểu ngày của Lab -> sort mặc định "mới nhất lên đầu".
// (Received_Date / Delivery_Date / Return_Date đều kết thúc bằng "Date".)
export const isDateColumn = (col) => /(?:^|[_ ])date$|Date$/.test(String(col));

// Lab hiện không có cột số định dạng nghìn -> để Set rỗng (giữ chỗ mở rộng).
export const LAB_NUMERIC_COLS = new Set([]);

/** Nhãn hiển thị mặc định của 1 cột Lab (không xét cột mở rộng). */
export const labColumnLabel = (name) => LAB_COLUMN_LABELS[name] || name;

/**
 * Tạo hàm lấy nhãn cột có xét metadata cột mở rộng (customColumns từ backend).
 * @param {Array<{ColumnName: string, Label?: string}>} customColumns
 * @returns {(col: string) => string}
 */
export const makeLabColumnLabel = (customColumns = []) => (col) => {
    const custom = customColumns.find((c) => c.ColumnName === col);
    if (custom && custom.Label) return custom.Label;
    return LAB_COLUMN_LABELS[col] || col;
};

/** Chuẩn hoá giá trị 1 ô để hiển thị (bỏ dấu " thừa & định dạng ngày DD/MM/YYYY). */
const LAB_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/;

export const labDisplayValue = (col, value) => {
    if (value === null || value === undefined) return '';
    const cleaned = cleanDisplayText(value);
    if (!cleaned) return '';
    if (isDateColumn(col) || LAB_ISO_DATE_RE.test(cleaned)) {
        return formatDateOnly(cleaned, '');
    }
    return cleaned;
};

// Template dự phòng riêng cho modal "Tạo sheet Lab mới" của trang Quản lý Lab
// (clone cấu trúc 18 cột chuẩn từ backend SHEET_TEMPLATES.lab).
export const LAB_FALLBACK_TEMPLATES = [
    { value: 'lab', label: 'lab — Sheet Lab (18 cột chuẩn)' },
    { value: 'blank', label: 'blank — Bảng trống' },
];

// Fallback dùng khi backend chưa trả templates: định dạng object như API
// (NewSheetModal đọc Object.entries(templates) -> {key: {description, columnCount}}).
export const LAB_FALLBACK_TEMPLATES_MAP = {
    lab: { description: 'Sheet Lab (18 cột chuẩn)', columnCount: 18, orderBy: 'Received_Date DESC, STT' },
    blank: { description: 'Bảng trống', columnCount: 0, orderBy: 'StagingID DESC' },
};

// 13 SourceKey hệ thống của Lab — modal Xóa sheet hiển thị ổ khóa 🔒
// (không thể xóa), đồng bộ với key trong migration sql/create_lab_tables.sql.
export const LAB_SYSTEM_KEYS = new Set(LAB_FALLBACK_SOURCES.map((s) => s.key));

/**
 * Chuẩn hoá key sheet Lab: luôn tiền tố "lab_", chỉ a-z/0-9/_.
 * Giúp modal Tạo sheet của Lab luôn sinh đúng quy ước backend.
 */
export const normalizeLabKey = (raw) => {
    const cleaned = String(raw || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!cleaned) return '';
    return cleaned.startsWith('lab_') ? cleaned : `lab_${cleaned}`;
};
