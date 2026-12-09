import apiClient from './apiClient';

export const searchSlides = (params = {}, config = {}) =>
    apiClient.get('/slides/search', { params, ...config });

export const reindexSlides = (config = {}) =>
    apiClient.post('/slides/reindex', {}, config);

export default { searchSlides, reindexSlides };
