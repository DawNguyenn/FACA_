import apiClient from './apiClient';

/**
 * labService.js — gọi API cho trang "Quản lý Lab".
 *
 * Lab TÁI SỬ DỤNG HOÀN TOÀN module Warehouse backend: các sheet Lab đã đăng ký
 * trong dbo.Staging_Sources (SourceKey tiền tố "lab_") nên dùng CHUNG mọi
 * endpoint /warehouse/:source (list, distinct, CRUD dòng/cột, bulk-save, meta).
 * Không có endpoint riêng cho Lab — tiết kiệm tối đa logic gọi database.
 */

const BASE = '/warehouse';

/**
 * GET /warehouse/:source?page&limit&search&sortBy&sortDir&filters — 1 trang dữ liệu Lab.
 * (source là key sheet Lab, vd 'lab_chs_y26')
 */
export const fetchLabRows = (source, { page = 1, limit = 50, search = '', sortBy = '', sortDir = '', filters = null, all = false } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search) params.set('search', search);
    if (sortBy) {
        params.set('sortBy', sortBy);
        params.set('sortDir', sortDir === 'desc' ? 'desc' : 'asc');
    }
    if (filters && Object.keys(filters).length) params.set('filters', JSON.stringify(filters));
    if (all) params.set('all', '1');
    return apiClient.get(`${BASE}/${encodeURIComponent(source)}?${params.toString()}`).then((r) => r.data);
};

/** GET /warehouse/:source/distinct/:column — giá trị độc bản 1 cột cho menu Filter kiểu Excel. */
export const fetchLabDistinctValues = (source, column, { search = '', filters = null } = {}) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (filters && Object.keys(filters).length) params.set('filters', JSON.stringify(filters));
    const qs = params.toString();
    return apiClient
        .get(`${BASE}/${encodeURIComponent(source)}/distinct/${encodeURIComponent(column)}${qs ? `?${qs}` : ''}`)
        .then((r) => r.data);
};

/**
 * GET /warehouse/lab-options — danh sách Model và Config gợi ý từ DB
 * dùng cho ô nhập Model / Config trên các form Lab.
 */
export const fetchLabModelConfigOptions = (config = {}) =>
    apiClient.get(`${BASE}/lab-options`, config).then((r) => r.data);

export const createLabInboundOrder = (payload, config = {}) =>
    apiClient.post(`${BASE}/inbound`, payload, config);

export const createLabPickingRequest = (payload, config = {}) =>
    apiClient.post(`${BASE}/picking-request`, payload, config);

export const fetchLabPickingRequests = (params = {}, config = {}) =>
    apiClient.get(`${BASE}/picking-requests`, { params, ...config });

export const fetchLabPickingRequestDetail = (reqId, config = {}) =>
    apiClient.get(`${BASE}/picking-requests/${reqId}`, config);

export const updateLabPickingRequest = (reqId, payload, config = {}) =>
    apiClient.put(`${BASE}/picking-request/${reqId}`, payload, config);

export const deliverLabPickingRequest = (reqId, config = {}) =>
    apiClient.post(`${BASE}/picking-request/${reqId}/deliver`, {}, config);

export const fetchInventoryTransactions = (params = {}, config = {}) =>
    apiClient.get(`${BASE}/inventory-transactions`, { params, ...config });

export default {
    fetchLabRows,
    fetchLabDistinctValues,
    fetchLabModelConfigOptions,
    createLabInboundOrder,
    createLabPickingRequest,
    fetchLabPickingRequests,
    fetchLabPickingRequestDetail,
    updateLabPickingRequest,
    deliverLabPickingRequest,
    fetchInventoryTransactions,
};
