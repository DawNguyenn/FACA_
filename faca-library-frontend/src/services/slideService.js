import apiClient from './apiClient';

export const searchSlides = (params = {}, config = {}) =>
    apiClient.get('/slides/search', { params, ...config });

export const reindexSlides = (config = {}) =>
    apiClient.post('/slides/reindex', {}, config);

export const fetchReindexStatus = (config = {}) =>
    apiClient.get('/slides/reindex/status', config);

export const fetchDefectSummary = (config = {}) =>
    apiClient.get('/slides/defect-summary', config);

export default { searchSlides, reindexSlides, fetchReindexStatus, fetchDefectSummary };
