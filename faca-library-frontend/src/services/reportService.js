import apiClient from './apiClient';

export const fetchErrorReports = (params = {}, config = {}) =>
    apiClient.get('/reports', { params, ...config });

export const syncErrorReports = (config = {}) =>
    apiClient.post('/reports/sync', {}, config);

export default { fetchErrorReports, syncErrorReports };
