import { Link, Route, Routes, useParams } from 'react-router';
import AppShell from './AppShell';
import { AuthProvider, RequireAuth, useAuth } from './Auth';
import MarketsPage from './MarketsPage';
import PageHeading from './PageHeading';
import { EditAccountPage, LoginPage, RegisterPage } from './AccountPages';

function WelcomePage() {
    const { user } = useAuth();
    return (
        <section className="welcome" aria-label="Welcome">
            <img src="/images/wolfie-logo.png" width="1464" height="1054" alt="" />
            <PageHeading title="Wolfiehood" />
            <p>Research stocks, discover investor recommendations, and practice trading with simulated money.</p>
            <div className="welcome-actions">
                {user ? <Link className="button primary" to="/portfolio">View Portfolio</Link> : <>
                <Link className="button primary" to="/register">Create Account</Link>
                <Link className="button" to="/login">Log In</Link>
                <Link className="guest-link" to="/markets">Continue as Guest</Link>
                </>}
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
        <AuthProvider>
            <Routes>
                <Route element={<AppShell />}>
                    <Route index element={<WelcomePage />} />
                    <Route path="login" element={<LoginPage />} />
                    <Route path="register" element={<RegisterPage />} />
                    <Route path="markets" element={<MarketsPage />} />
                    <Route path="stocks/:symbol" element={<StockPage />} />
                    <Route path="trending" element={<PageHeading title="Trending Stocks" />} />
                    <Route path="lists" element={<PageHeading title="Recommendation Lists" />} />
                    <Route path="lists/:listId" element={<PageHeading title="Recommendation List" />} />
                    <Route path="investors" element={<PageHeading title="Investors" />} />
                    <Route path="investors/:userId" element={<PageHeading title="Investor Profile" />} />
                    <Route element={<RequireAuth />}>
                        <Route path="portfolio" element={<PageHeading title="Portfolio" />} />
                        <Route path="account/edit" element={<EditAccountPage />} />
                    </Route>
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
            </Routes>
        </AuthProvider>
    );
}
