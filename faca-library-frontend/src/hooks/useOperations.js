import { useQuery } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import apiClient from '../services/apiClient';
import { getUserRoleId } from '../services/authUtils';

export function useOperations(resource, params = {}, enabled = true) {
    const { user } = useAuth();
    const uid = user?.user_id ?? user?.userId ?? user?.id ?? user?.username;
    return useQuery({
        queryKey: ['operations', uid, getUserRoleId(user), resource, params],
        enabled: Boolean(user && enabled),
        staleTime: 15000,
        refetchOnWindowFocus: true,
        retry: false,
        queryFn: async ({ signal }) => (await apiClient.get('/operations/' + resource, { params, signal })).data.data,
    });
}
