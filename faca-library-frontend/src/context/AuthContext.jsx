import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from '../hooks/useAuth';
import { fetchCurrentUser } from '../services/authService';
import {
    canApproveMaterialRequestUser,
    canEditWarehouseUser,
    getCurrentUser,
    isAdminUser,
} from '../services/authUtils';
import { TOKEN_KEY, USER_KEY } from '../services/apiClient';

// Deduplicate concurrent GET /api/auth/me calls (e.g. React StrictMode double-effect)
let inFlightMePromise = null;

function requestMeOnce() {
    if (!inFlightMePromise) {
        inFlightMePromise = fetchCurrentUser()
            .then((res) => res.data?.user || null)
            .finally(() => {
                inFlightMePromise = null;
            });
    }
    return inFlightMePromise;
}

export default function AuthProvider({ children }) {
    const [user, setUser] = useState(() => getCurrentUser());
    const [loading, setLoading] = useState(() => Boolean(localStorage.getItem(TOKEN_KEY)));

    const setAuthUser = useCallback((nextUser) => {
        setUser(nextUser || null);
        if (nextUser) {
            try {
                localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
            } catch {
                // Ignore storage quota errors
            }
        } else {
            localStorage.removeItem(USER_KEY);
        }
    }, []);

    const refreshUser = useCallback(async () => {
        const token = localStorage.getItem(TOKEN_KEY);
        if (!token) {
            setAuthUser(null);
            setLoading(false);
            return null;
        }

        try {
            const data = await requestMeOnce();
            if (data) {
                setAuthUser(data);
            }
            return data;
        } catch (err) {
            console.error('Không thể xác thực phiên qua /auth/me:', err);
            const cached = getCurrentUser();
            setUser(cached);
            return cached;
        } finally {
            setLoading(false);
        }
    }, [setAuthUser]);

    const logout = useCallback(() => {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        setUser(null);
    }, []);

    useEffect(() => {
        let active = true;
        const token = localStorage.getItem(TOKEN_KEY);
        if (!token) return undefined;

        requestMeOnce()
            .then((data) => {
                if (!active) return;
                if (data) setAuthUser(data);
            })
            .catch((err) => {
                if (!active) return;
                console.error('Không thể xác thực phiên qua /auth/me:', err);
                setUser(getCurrentUser());
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [setAuthUser]);

    useEffect(() => {
        const onUserUpdated = () => {
            refreshUser();
        };
        window.addEventListener('user:updated', onUserUpdated);
        return () => window.removeEventListener('user:updated', onUserUpdated);
    }, [refreshUser]);

    const value = useMemo(
        () => ({
            user,
            loading,
            isAdmin: isAdminUser(user),
            canApproveMaterialRequest: canApproveMaterialRequestUser(user),
            canEditWarehouse: canEditWarehouseUser(user),
            setAuthUser,
            refreshUser,
            logout,
        }),
        [user, loading, setAuthUser, refreshUser, logout],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
