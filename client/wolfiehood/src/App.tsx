import { Link, Route, Routes } from 'react-router';
import AppShell from './AppShell';
import { AuthProvider, RequireAuth, useAuth } from './Auth';
import { InvestorPage, InvestorsPage, TrendingPage } from './InvestorsPage';
import ListPage from './ListPage';
import ListsPage from './ListsPage';
import PortfolioPage from './PortfolioPage';
import StockPage from './StockPage';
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
                    <Route path="trending" element={<TrendingPage />} />
                    <Route path="lists" element={<ListsPage />} />
                    <Route path="lists/:listId" element={<ListPage />} />
                    <Route path="investors" element={<InvestorsPage />} />
                    <Route path="investors/:userId" element={<InvestorPage />} />
                    <Route element={<RequireAuth />}>
                        <Route path="portfolio" element={<PortfolioPage />} />
                        <Route path="account/edit" element={<EditAccountPage />} />
                    </Route>
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
            </Routes>
        </AuthProvider>
    );
}
