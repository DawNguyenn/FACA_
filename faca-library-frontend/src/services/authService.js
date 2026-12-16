import apiClient from './apiClient';

export const login = (payload) => apiClient.post('/auth/login', payload);

export const register = (payload) => apiClient.post('/auth/register', payload);

export const forgotPassword = (email) =>
    apiClient.post('/auth/forgot-password', { email });

export const resetPassword = (payload) =>
    apiClient.post('/auth/reset-password', payload);

export const fetchCurrentUser = (config = {}) =>
    apiClient.get('/auth/me', config);

const scopedTokenCache = new Map();

/**
 * Yêu cầu short-lived scoped token (5 phút) chỉ dùng cho 'media' hoặc 'sse'.
 * Cache nội bộ 4 phút để tránh gọi lặp lại khi xem nhiều slide.
 */
export const requestScopedToken = async (purpose, fileId = null, { forceRefresh = false } = {}) => {
    const cacheKey = `${purpose}::${fileId || ''}`;
    if (!forceRefresh) {
        const cached = scopedTokenCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.token;
        }
    }
    const payload = fileId ? { purpose, fileId } : { purpose };
    const { data } = await apiClient.post('/auth/scoped-token', payload);
    const token = data?.token || '';
    const ttlMs = Math.max(30_000, ((Number(data?.expiresInSeconds) || 300) - 60) * 1000);
    if (token) {
        scopedTokenCache.set(cacheKey, { token, expiresAt: Date.now() + ttlMs });
    }
    return token;
};

export default {
    login,
    register,
    forgotPassword,
    resetPassword,
    fetchCurrentUser,
    requestScopedToken,
};
