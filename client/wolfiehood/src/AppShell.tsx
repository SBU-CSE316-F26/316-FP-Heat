import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, matchPath, useLocation, useNavigate } from 'react-router';
import { useAuth } from './Auth';

const publicLinks = [
    { to: '/markets', label: 'Markets' },
    { to: '/trending', label: 'Trending' },
    { to: '/lists', label: 'Lists' },
    { to: '/investors', label: 'Investors' }
];

function AccountMenu() {
    const menu = useRef<HTMLDetailsElement>(null);
    const trigger = useRef<HTMLElement>(null);
    const location = useLocation();
    const navigate = useNavigate();
    const { user, logout } = useAuth();
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);

    useEffect(() => {
        if (menu.current) menu.current.open = false;
    }, [location.key]);

    useEffect(() => {
        function closeOnOutsideClick(event: PointerEvent) {
            const details = menu.current;
            if (details && event.target instanceof Node && !details.contains(event.target)) {
                details.open = false;
            }
        }

        document.addEventListener('pointerdown', closeOnOutsideClick);
        return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
    }, []);

    async function signOut() {
        setPending(true);
        setError('');
        try {
            await logout();
            navigate('/', { replace: true });
        } catch {
            setError('Could not log out. Try again.');
        } finally {
            setPending(false);
        }
    }

    return (
        <details className="account-menu" ref={menu} onKeyDown={(event) => {
            if (event.key === 'Escape' && menu.current?.open) {
                menu.current.open = false;
                trigger.current?.focus();
            }
        }}>
            <summary ref={trigger}>
                {user?.avatarUrl && <img src={user.avatarUrl} alt="" />}
                {user ? user.username : 'Account'}
            </summary>
            <div className="account-links">
                {user ? <>
                    <Link to="/account/edit" state={{ returnTo: location.pathname + location.search }}>Edit Account</Link>
                    <button type="button" onClick={signOut} disabled={pending}>Log Out</button>
                    {error && <p role="alert">{error}</p>}
                </> : <>
                    <Link to="/login">Log In</Link>
                    <Link to="/register">Create Account</Link>
                </>}
            </div>
        </details>
    );
}

function NavigationBar() {
    const { pathname } = useLocation();
    const { user } = useAuth();
    const links = user ? [...publicLinks, { to: '/portfolio', label: 'Portfolio' }] : publicLinks;

    return (
        <header className="site-header">
            <div className="nav-bar">
                <Link className="brand" to="/" aria-label="Wolfiehood home">
                    <img src="/images/wolfie-logo.png" width="1464" height="1054" alt="" />
                    <span>Wolfiehood</span>
                </Link>
                <nav aria-label="Main navigation">
                    {links.map(({ to, label }) => {
                        const exact = matchPath(to, pathname);
                        const nested = matchPath({ path: to, end: false }, pathname)
                            || (to === '/markets' && matchPath('/stocks/:symbol', pathname));
                        let current: 'page' | 'location' | undefined;
                        if (exact) current = 'page';
                        else if (nested) current = 'location';

                        return <Link key={to} to={to} aria-current={current}>{label}</Link>;
                    })}
                </nav>
                <AccountMenu />
            </div>
        </header>
    );
}

export default function AppShell() {
    return (
        <>
            <a className="skip-link" href="#main-content">Skip to content</a>
            <NavigationBar />
            <main id="main-content" className="page" tabIndex={-1}>
                <Outlet />
            </main>
        </>
    );
}
