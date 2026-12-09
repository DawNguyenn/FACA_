import apiClient from './apiClient';

export const login = (payload) => apiClient.post('/auth/login', payload);

export const register = (payload) => apiClient.post('/auth/register', payload);

export const forgotPassword = (email) =>
    apiClient.post('/auth/forgot-password', { email });

export const resetPassword = (payload) =>
    apiClient.post('/auth/reset-password', payload);

export const fetchCurrentUser = (config = {}) =>
    apiClient.get('/auth/me', config);

export default {
    login,
    register,
    forgotPassword,
    resetPassword,
    fetchCurrentUser,
};
