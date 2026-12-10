import apiClient from './apiClient';

const BASE = '/npi-requests';

export const fetchNpiRequests = (params = {}, config = {}) =>
    apiClient.get(BASE, { params, ...config });

export const fetchNpiRequestDetail = (requestId, config = {}) =>
    apiClient.get(`${BASE}/${requestId}`, config);

export const fetchNpiRequestLogs = (requestId, config = {}) =>
    apiClient.get(`${BASE}/${requestId}/logs`, config);

export const fetchNpiPmUsers = (params = { limit: 200 }, config = {}) =>
    apiClient.get(`${BASE}/pm-users`, { params, ...config });

export const createNpiRequest = (payload, config = {}) =>
    apiClient.post(BASE, payload, config);

export const confirmNpiRequestPm = (requestId, payload, config = {}) =>
    apiClient.patch(`${BASE}/${requestId}/pm-confirm`, payload, config);

export const confirmNpiRequestWarehouse = (requestId, payload, config = {}) =>
    apiClient.patch(`${BASE}/${requestId}/warehouse-confirm`, payload, config);

export const exportNpiRequestExcel = (payload, config = {}) =>
    apiClient.post(`${BASE}/export-excel`, payload, {
        responseType: 'blob',
        ...config,
    });

export default {
    fetchNpiRequests,
    fetchNpiRequestDetail,
    fetchNpiRequestLogs,
    fetchNpiPmUsers,
    createNpiRequest,
    confirmNpiRequestPm,
    confirmNpiRequestWarehouse,
    exportNpiRequestExcel,
};
