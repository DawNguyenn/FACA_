import apiClient from './apiClient';

const BASE = '/announcements';
export const ANNOUNCEMENTS_UPDATED_EVENT = 'facts:announcements-updated';

export const emitAnnouncementsUpdated = () => {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(ANNOUNCEMENTS_UPDATED_EVENT));
    }
};

export const fetchHomeAnnouncements = (params = { page: 1, limit: 4 }, config = {}) =>
    apiClient.get(BASE, {
        params: { ...params, _t: Date.now() },
        ...config,
    });

export const fetchAnnouncementDetail = (id, config = {}) =>
    apiClient.get(`${BASE}/${id}`, {
        params: { _t: Date.now() },
        ...config,
    });

export const fetchAdminAnnouncements = (config = {}) =>
    apiClient.get(`${BASE}/admin`, {
        params: { _t: Date.now() },
        ...config,
    });

export const createAnnouncement = async (payload, config = {}) => {
    const res = await apiClient.post(BASE, payload, config);
    emitAnnouncementsUpdated();
    return res;
};

export const updateAnnouncement = async (id, payload, config = {}) => {
    const res = await apiClient.put(`${BASE}/${id}`, payload, config);
    emitAnnouncementsUpdated();
    return res;
};

export const togglePinAnnouncement = async (id, payload = {}, config = {}) => {
    const res = await apiClient.patch(`${BASE}/${id}/pin`, payload, config);
    emitAnnouncementsUpdated();
    return res;
};

export const deleteAnnouncement = async (id, config = {}) => {
    const res = await apiClient.delete(`${BASE}/${id}`, config);
    emitAnnouncementsUpdated();
    return res;
};

export default {
    ANNOUNCEMENTS_UPDATED_EVENT,
    emitAnnouncementsUpdated,
    fetchHomeAnnouncements,
    fetchAnnouncementDetail,
    fetchAdminAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    togglePinAnnouncement,
    deleteAnnouncement,
};
