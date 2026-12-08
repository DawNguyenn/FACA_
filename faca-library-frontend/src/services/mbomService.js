import apiClient from './apiClient';

/**
 * mbomService — gọi API MBOM (tra cứu cấu hình & vật tư).
 * Tất cả request đã được apiClient gắn tự động header Authorization: Bearer <token>.
 */
export const fetchMbomConfigs = (params = {}, config = {}) =>
  apiClient.get('/mbom/configs', { ...config, params });

export const fetchMbomModels = (config) => apiClient.get('/mbom/models', config);

export const fetchMbomItems = (params = {}, config = {}) =>
  apiClient.get('/mbom/items', { ...config, params });

export const fetchMbomProcesses = (mbomId) =>
  apiClient.get(`/mbom/${mbomId}/processes`);

export const resolvePartNo = (params) =>
  apiClient.get('/mbom/resolve-part-no', { params });
