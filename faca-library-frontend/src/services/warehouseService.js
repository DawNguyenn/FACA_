import apiClient from './apiClient';

// Số dòng mỗi trang — phân trang phía Database
export const PAGE_LIMIT = 50;

/**
 * GET trả về JSON body (apiClient tự gắn Authorization).
 * @param {string} url
 * @param {Object} [config] — cấu hình axios bổ sung, vd { signal } để huỷ request cũ khi bấm sort liên tục
 */
const getJSON = async (url, config = {}) => {
    const { data } = await apiClient.get(url, config);
    return data;
};

/** POST/PUT và trả về JSON body (dùng cho inline editing) */
const sendJSON = async (method, url, body) => {
    const { data } = await apiClient({ method, url, data: body });
    return data;
};

/**
 * GET /warehouse/sources — danh mục sheet động + các template để clone khi tạo sheet mới.
 * @returns {Promise<{success, sources, templates}>}
 */
export const fetchWarehouseSources = () => getJSON('/warehouse/sources');

/**
 * GET /warehouse/:source?page&limit&search&sortBy&sortDir&filters — dữ liệu 1 trang của sheet (SQL Server).
 * @param {string} source — key sheet (vd 'sbn27')
 * @param {{page?: number, limit?: number, search?: string, sortBy?: string, sortDir?: 'asc'|'desc', filters?: Object, signal?: AbortSignal}} opts
 *        filters — bộ lọc đa cột kiểu Excel { Vendor: ['Foxconn'], Build: ['MP'] }
 * @returns {Promise<{success, columns, customColumns, data, pagination, message}>}
 */
export const fetchWarehouseRows = (
    source,
    { page = 1, pageSize, limit = PAGE_LIMIT, search = '', keyword = '', sortBy = '', sortDir = '', sortOrder = '', filters = null, signal } = {},
) => {
    const resolvedSize = pageSize ?? limit;
    const resolvedSearch = keyword || search;
    const resolvedDir = (sortOrder || sortDir) === 'desc' ? 'desc' : 'asc';
    const params = new URLSearchParams({
        page: String(page),
        pageSize: String(resolvedSize),
        limit: String(resolvedSize),
    });
    if (resolvedSearch) {
        params.set('keyword', resolvedSearch);
        params.set('search', resolvedSearch);
    }
    // Chỉ gửi tham số sắp xếp khi người dùng đã click 1 cột (backend whitelist lại lần nữa)
    if (sortBy) {
        params.set('sortBy', sortBy);
        params.set('sortOrder', resolvedDir);
        params.set('sortDir', resolvedDir);
    }
    // Bộ lọc đa cột kiểu Excel — backend parse JSON + whitelist cột
    if (filters && Object.keys(filters).length) params.set('filters', JSON.stringify(filters));
    // `signal` cho phép huỷ request đang chờ khi người dùng bấm sort / đổi trang / gõ tìm kiếm liên tục
    return getJSON(`/warehouse/${source}?${params.toString()}`, { signal });
};

/**
 * GET /warehouse/:source/distinct/:column — giá trị độc bản của 1 cột (kèm số dòng)
 * để dựng menu Filter kiểu Excel (checkbox + search + Select All).
 * @param {string} source — key sheet
 * @param {string} column — tên cột SQL
 * @param {{search?: string, filters?: Object}} opts — search lọc LIKE; filters là bộ lọc
 *        các cột KHÁC đang active (backend tự loại cột hiện tại)
 * @returns {Promise<{success, column, values: Array<{value: string, count: number}>}>}
 */
export const fetchDistinctColumnValues = (source, column, { search = '', filters = null } = {}) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (filters && Object.keys(filters).length) params.set('filters', JSON.stringify(filters));
    const qs = params.toString();
    return getJSON(`/warehouse/${encodeURIComponent(source)}/distinct/${encodeURIComponent(column)}${qs ? `?${qs}` : ''}`);
};

/**
 * PUT /warehouse/:source/rows/:rowId — cập nhật 1 dòng.
 * @param {string} source — key sheet
 * @param {number|string} rowId — StagingID
 * @param {Object} values — map columnName -> value
 */
export const updateWarehouseRow = (source, rowId, values) =>
    sendJSON('put', `/warehouse/${source}/rows/${rowId}`, { values });

/**
 * POST /warehouse/:source/rows — thêm dòng mới.
 */
export const createWarehouseRow = (source, values) =>
    sendJSON('post', `/warehouse/${source}/rows`, { values });

/**
 * POST /warehouse/:source/columns — thêm cột mới (ALTER TABLE + lưu metadata).
 */
export const createWarehouseColumn = (source, column) =>
    sendJSON('post', `/warehouse/${source}/columns`, column);

/**
 * POST /warehouse/sources — tạo sheet mới (tự tạo bảng SQL theo template).
 * @param {{key: string, label: string, templateKey: string}} payload
 */
export const createWarehouseSource = ({ key, label, templateKey }) =>
    sendJSON('post', '/warehouse/sources', { key, label, templateKey });

/**
 * DELETE /warehouse/sources/:key — xoá sheet (DROP TABLE) — chỉ Admin & Warehouse.
 */
export const deleteWarehouseSource = async (key) => {
    const { data } = await apiClient.delete(`/warehouse/sources/${encodeURIComponent(key)}`);
    return data;
};

/**
 * GET /warehouse/sources/:source/meta — khối metadata HEADER của sheet
 * (tên file gốc, người nhập, thời gian import, tổng bản ghi, dự án/build, trạng thái).
 * @returns {Promise<{success, sourceKey, tableName, sheetHeader}>}
 */
export const fetchSheetMeta = (source) =>
    getJSON(`/warehouse/sources/${encodeURIComponent(source)}/meta`);

/**
 * PUT /warehouse/sources/:source/meta — cập nhật metadata header (Admin & Warehouse).
 * @param {Object} meta { fileName, importedBy, importedAt, projectCode, buildVersion, status, description }
 */
export const updateSheetMeta = (source, meta) =>
    sendJSON('put', `/warehouse/sources/${encodeURIComponent(source)}/meta`, meta);

/**
 * GET /warehouse/projects — danh sách dự án (dùng cho Tab/Sheet lựa chọn Inventory Lots).
 * @param {{page?: number, limit?: number, search?: string}} opts
 * @returns {Promise<{data: Array<{ProjectID, ProjectCode, ProjectName}>, pagination}>}
 */
export const getProjectsPaginated = ({
    page = 1,
    limit = 100,
    search = '',
} = {}) => {
    const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
    });
    if (search) params.set('search', search);
    return getJSON(`/warehouse/projects?${params.toString()}`);
};

/** GET /warehouse/:source?all=1&limit=... — tải toàn bộ dòng cho Data Grid. */
export const fetchWarehouseGridRows = (source, { limit = 20000 } = {}) =>
    getJSON(`/warehouse/${encodeURIComponent(source)}?all=1&limit=${limit}`);

/** DELETE /warehouse/:source/columns/:colName — xóa cột khỏi bảng staging. */
export const deleteWarehouseColumn = async (source, colName) => {
    const { data } = await apiClient.delete(
        `/warehouse/${encodeURIComponent(source)}/columns/${encodeURIComponent(colName)}`,
    );
    return data;
};

/** POST /warehouse/:source/bulk-save — lưu hàng loạt thay đổi từ Data Grid. */
export const bulkSaveWarehouseRows = (source, payload) =>
    sendJSON('post', `/warehouse/${encodeURIComponent(source)}/bulk-save`, payload);

export default {
    fetchWarehouseSources,
    fetchWarehouseRows,
    fetchDistinctColumnValues,
    updateWarehouseRow,
    createWarehouseRow,
    createWarehouseColumn,
    deleteWarehouseColumn,
    bulkSaveWarehouseRows,
    fetchWarehouseGridRows,
    createWarehouseSource,
    deleteWarehouseSource,
    fetchSheetMeta,
    updateSheetMeta,
};
