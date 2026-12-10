import apiClient from './apiClient';

export const NOTIFICATIONS_REFRESH_EVENT = 'notifications:refresh';

export const emitNotificationsRefresh = () => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH_EVENT));
};

export const fetchNotifications = (params = {}, config = {}) =>
    apiClient.get('/notifications', { params, ...config });

export const markNotificationRead = (notificationId, config = {}) =>
    apiClient.patch(`/notifications/${notificationId}/read`, {}, config);

export const markAllNotificationsRead = (config = {}) =>
    apiClient.patch('/notifications/read-all', {}, config);

export const deleteReadNotifications = (config = {}) =>
    apiClient.delete('/notifications/read', config);

export const deleteNotification = (notificationId, config = {}) =>
    apiClient.delete(`/notifications/${notificationId}`, config);

export default {
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteReadNotifications,
    deleteNotification,
};
