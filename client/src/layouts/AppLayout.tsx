/**
 * AppLayout.tsx
 *
 * The frame every page behind the login shares: the header, and below it the
 * page whose URL matched, which goes where <Outlet> is.
 */
import { Outlet, Navigate } from 'react-router';
import AppHeader from '@/components/AppHeader';
import { useSession } from '@/context/SessionContext';

export default function AppLayout() {
    const { user } = useSession();

    if(user === undefined){
        return <p>Loading…</p>;
    }

    if (user === null) {
        return <Navigate to="/" replace />;
    }

    return (
        <div id="app" className="flex h-screen flex-col">
            <AppHeader />
            <Outlet />
        </div>
    );
}
