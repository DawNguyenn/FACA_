// ============================================================================
// hooks/useMasterData.js — Hook React Query dung chung cho danh muc Master Data
// (Projects, Builds, Vendors, Materials, Roles) voi staleTime 5 phut de tranh
// nhieu component con cung goi lap lai 1 API khi render.
// ============================================================================
import { useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '../services/apiClient';

const MASTER_STALE_TIME = 5 * 60 * 1000;

const extractList = (res) => {
    const body = res?.data;
    if (Array.isArray(body?.data)) return body.data;
    if (Array.isArray(body)) return body;
    return [];
};

export function useProjects(options = {}) {
    return useQuery({
        queryKey: ['masterData', 'projects'],
        queryFn: async () => extractList(await apiClient.get('/warehouse/projects', { params: { page: 1, pageSize: 200 } })),
        staleTime: MASTER_STALE_TIME,
        ...options,
    });
}

export function useBuilds(options = {}) {
    return useQuery({
        queryKey: ['masterData', 'builds'],
        queryFn: async () => extractList(await apiClient.get('/warehouse/builds', { params: { page: 1, pageSize: 200 } })),
        staleTime: MASTER_STALE_TIME,
        ...options,
    });
}

export function useVendors(options = {}) {
    return useQuery({
        queryKey: ['masterData', 'vendors'],
        queryFn: async () => extractList(await apiClient.get('/warehouse/vendors', { params: { page: 1, pageSize: 200 } })),
        staleTime: MASTER_STALE_TIME,
        ...options,
    });
}

export function useMaterials(options = {}) {
    return useQuery({
        queryKey: ['masterData', 'materials'],
        queryFn: async () => extractList(await apiClient.get('/warehouse/materials', { params: { page: 1, pageSize: 200 } })),
        staleTime: MASTER_STALE_TIME,
        ...options,
    });
}

export function useRoles(options = {}) {
    return useQuery({
        queryKey: ['masterData', 'roles'],
        queryFn: async () => extractList(await apiClient.get('/role-requests/roles')),
        staleTime: MASTER_STALE_TIME,
        ...options,
    });
}

export function useInvalidateMasterData() {
    const queryClient = useQueryClient();
    return () => queryClient.invalidateQueries({ queryKey: ['masterData'] });
}
