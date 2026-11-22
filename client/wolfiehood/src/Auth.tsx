import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';
import { api, ApiError, json, type Account } from './api';

interface AuthValue {
    user: Account | null;
    loading: boolean;
    login(email: string, password: string): Promise<void>;
    logout(): Promise<void>;
    setUser(value: Account | null): void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<Account | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const controller = new AbortController();
        void api<Account>('/auth/me', { signal: controller.signal })
            .then(setUser)
            .catch(() => undefined)
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, []);

    async function login(email: string, password: string) {
        const result = await api<{ user: Account }>('/auth/login', json('POST', { email, password }));
        setUser(result.user);
    }

    async function logout() {
        try {
            await api('/auth/logout', { method: 'POST' });
        } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401) throw error;
        }
        setUser(null);
    }

    return <AuthContext.Provider value={{ user, loading, login, logout, setUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const value = useContext(AuthContext);
    if (!value) throw new Error('AuthProvider is missing.');
    return value;
}

export function RequireAuth() {
    const { user, loading } = useAuth();
    if (loading) return <p role="status">Checking your session…</p>;
    if (!user) return <Navigate to="/login" replace />;
    return <Outlet />;
}
