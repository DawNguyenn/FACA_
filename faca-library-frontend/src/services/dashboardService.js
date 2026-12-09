import apiClient from './apiClient';

export const fetchDashboardStats = (config = {}) =>
    apiClient.get('/dashboard/stats', config);

export default { fetchDashboardStats };
