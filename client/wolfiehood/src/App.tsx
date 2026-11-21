import { useEffect } from 'react';
import { Link, Navigate, Route, Routes, useParams } from 'react-router';
import AppShell from './AppShell';

function PageHeading({ title }: { title: string }) {
    useEffect(() => {
        document.title = title === 'Wolfiehood' ? title : `${title} · Wolfiehood`;
    }, [title]);

    return <h1>{title}</h1>;
}

function WelcomePage() {
    return (
        <section className="welcome" aria-label="Welcome">
            <img src="/images/wolfie-logo.png" width="1464" height="1054" alt="" />
            <PageHeading title="Wolfiehood" />
            <p>Research stocks, discover investor recommendations, and practice trading with simulated money.</p>
            <div className="welcome-actions">
                <Link className="button primary" to="/register">Create Account</Link>
                <Link className="button" to="/login">Log In</Link>
                <Link className="guest-link" to="/markets">Continue as Guest</Link>
            </div>
        </section>
    );
}

function StockPage() {
    const { symbol } = useParams();
    return <PageHeading title={symbol?.toUpperCase() ?? 'Stock'} />;
}

function NotFoundPage() {
    return (
        <section>
            <PageHeading title="Page not found" />
            <p>Check the address or return to the welcome page.</p>
            <Link className="button" to="/">Go to Wolfiehood</Link>
        </section>
    );
}

export default function App() {
    return (
        <Routes>
            <Route element={<AppShell />}>
                <Route index element={<WelcomePage />} />
                <Route path="login" element={<PageHeading title="Log In" />} />
                <Route path="register" element={<PageHeading title="Create Account" />} />
                <Route path="markets" element={<PageHeading title="Markets" />} />
                <Route path="stocks/:symbol" element={<StockPage />} />
                <Route path="trending" element={<PageHeading title="Trending Stocks" />} />
                <Route path="lists" element={<PageHeading title="Recommendation Lists" />} />
                <Route path="lists/:listId" element={<PageHeading title="Recommendation List" />} />
                <Route path="investors" element={<PageHeading title="Investors" />} />
                <Route path="investors/:userId" element={<PageHeading title="Investor Profile" />} />
                <Route path="portfolio" element={<Navigate to="/login" replace />} />
                <Route path="account/edit" element={<Navigate to="/login" replace />} />
                <Route path="*" element={<NotFoundPage />} />
            </Route>
        </Routes>
    );
}
