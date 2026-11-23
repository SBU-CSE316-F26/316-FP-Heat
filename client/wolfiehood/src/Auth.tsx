import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';
import { api, ApiError, json, type Account } from './api';

interface AuthValue {
    user: Account | null;
    status: 'loading' | 'ready' | 'error';
    retry(): void;
    login(email: string, password: string): Promise<void>;
    logout(): Promise<void>;
    setUser(value: Account | null): void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<Account | null>(null);
    const [status, setStatus] = useState<AuthValue['status']>('loading');
    const [attempt, setAttempt] = useState(0);
    const pendingCheck = useRef<AbortController>(null);

    useEffect(() => {
        const controller = new AbortController();
        pendingCheck.current = controller;
        void api<Account>('/auth/me', { signal: controller.signal, cache: 'no-store' })
            .then(result => {
                if (controller.signal.aborted) return;
                setUser(result);
                setStatus('ready');
            })
            .catch(error => {
                if (controller.signal.aborted) return;
                if (error instanceof ApiError && error.status === 401) {
                    setUser(null);
                    setStatus('ready');
                } else {
                    setStatus('error');
                }
            });
        return () => controller.abort();
    }, [attempt]);

    function retry() {
        setStatus('loading');
        setAttempt(value => value + 1);
    }

    async function login(email: string, password: string) {
        const result = await api<{ user: Account }>('/auth/login', json('POST', { email, password }));
        pendingCheck.current?.abort();
        setUser(result.user);
        setStatus('ready');
    }

    async function logout() {
        try {
            await api('/auth/logout', { method: 'POST' });
        } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401) throw error;
        }
        setUser(null);
    }

    return <AuthContext.Provider value={{ user, status, retry, login, logout, setUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const value = useContext(AuthContext);
    if (!value) throw new Error('AuthProvider is missing.');
    return value;
}

export function RequireAuth() {
    const { user, status, retry } = useAuth();
    if (status === 'loading') return <p role="status">Checking your session…</p>;
    if (status === 'error') return <section>
        <p role="alert">Could not check your session.</p>
        <button className="button" type="button" onClick={retry}>Try again</button>
    </section>;
    if (!user) return <Navigate to="/login" replace />;
    return <Outlet />;
}
