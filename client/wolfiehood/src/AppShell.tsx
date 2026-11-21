import { useEffect, useRef } from 'react';
import { Link, Outlet, matchPath, useLocation } from 'react-router';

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

    return (
        <details className="account-menu" ref={menu} onKeyDown={(event) => {
            if (event.key === 'Escape' && menu.current?.open) {
                menu.current.open = false;
                trigger.current?.focus();
            }
        }}>
            <summary ref={trigger}>Account</summary>
            <div className="account-links">
                <Link to="/login">Log In</Link>
                <Link to="/register">Create Account</Link>
            </div>
        </details>
    );
}

function NavigationBar() {
    const { pathname } = useLocation();

    return (
        <header className="site-header">
            <div className="nav-bar">
                <Link className="brand" to="/" aria-label="Wolfiehood home">
                    <img src="/images/wolfie-logo.png" width="1464" height="1054" alt="" />
                    <span>Wolfiehood</span>
                </Link>
                <nav aria-label="Main navigation">
                    {publicLinks.map(({ to, label }) => {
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
