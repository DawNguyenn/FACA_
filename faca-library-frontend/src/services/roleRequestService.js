import apiClient from './apiClient';

export const fetchAllRoleRequests = (status, config = {}) => {
    const params = status && status !== 'all' ? { status } : undefined;
    return apiClient.get('/role-requests/all', { params, ...config });
};

export const fetchAvailableRoles = (config = {}) =>
    apiClient.get('/role-requests/roles', config);

export const fetchMyRoleRequests = (config = {}) =>
    apiClient.get('/role-requests/me', config);

export const submitRoleRequest = (payload, config = {}) =>
    apiClient.post('/role-requests', payload, config);

export const fetchPendingRoleRequestCount = (config = {}) =>
    apiClient.get('/role-requests/pending-count', config);

export const reviewRoleRequest = (id, action, payload = {}, config = {}) =>
    apiClient.put(`/role-requests/${id}/${action}`, payload && typeof payload === 'object' ? payload : {}, config);

export const deleteRoleRequest = (id, config = {}) =>
    apiClient.delete(`/role-requests/${id}`, config);

export default {
    fetchAvailableRoles,
    fetchMyRoleRequests,
    submitRoleRequest,
    fetchPendingRoleRequestCount,
    reviewRoleRequest,
    deleteRoleRequest,
};
