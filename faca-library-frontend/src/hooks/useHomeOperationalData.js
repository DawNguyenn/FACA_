import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import apiClient from '../services/apiClient';
import { fetchNpiRequests } from '../services/npiRequestService';
import { fetchErrorReports } from '../services/reportService';
import { fetchNotifications } from '../services/notificationService';
import { fetchDashboardStats } from '../services/dashboardService';

const list = (payload) => [payload, payload?.data, payload?.items, payload?.rows].find(Array.isArray) || [];

export function useHomeOperationalData(user) {
    const [page, setPage] = useState(1);
    const [activeTab, setActiveTab] = useState('pending');
    const options = (key, load) => ({
        queryKey: ['home', user?.user_id ?? user?.userId ?? user?.id ?? user?.username, user?.role_id ?? user?.role, ...key],
        enabled: Boolean(user && localStorage.getItem('token')),
        queryFn: async ({ signal }) => (await load({ signal })).data,
        refetchOnWindowFocus: true,
    });
    const queueOptions = (tab, queue) => {
        const current = activeTab === tab ? page : 1;
        return options([queue, current], config => fetchNpiRequests({ queue, page: current, pageSize: 15 }, config));
    };
    const pending = useQuery(queueOptions('pending', 'dashboard'));
    const mine = useQuery(queueOptions('mine', 'mine'));
    const inventory = useQuery(options(['stock'], config => apiClient.get('/dashboard/summary', config)));
    const stats = useQuery(options(['stats'], fetchDashboardStats));
    const reportPage = activeTab === 'faca' ? page : 1;
    const reports = useQuery(options(['reports', reportPage], config =>
        fetchErrorReports({ category: 'All', page: reportPage, pageSize: 15 }, config)));
    const notices = useQuery(options(['notifications'], config => fetchNotifications({ limit: 5 }, config)));
    const latestReports = list(reports.data);
    const failed = [pending, mine, inventory, stats, reports, notices].filter(q => q.isError);
    return {
        page, setPage, activeTab, setActiveTab,
        loading: (activeTab === 'pending' ? pending : activeTab === 'mine' ? mine : reports).isLoading,
        failed: failed.length > 0,
        retry: () => failed.forEach(q => q.refetch()),
        stats: stats.data?.data, statsLoading: stats.isLoading,
        pendingRequests: list(pending.data), myRequests: list(mine.data),
        latestReports, notices: list(notices.data).slice(0, 3),
        counts: {
            pendingTotal: pending.data?.pagination?.totalItems,
            mineTotal: mine.data?.pagination?.totalItems,
            overdueSla: pending.data?.overdueSla,
            lowStock: inventory.data?.data?.lowStock,
            reportsTotal: reports.data?.pagination?.totalItems,
            reportsThisWeek: reports.data?.recent,
        },
    };
}
