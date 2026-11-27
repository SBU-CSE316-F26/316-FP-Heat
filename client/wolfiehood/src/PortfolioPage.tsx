import { useState } from 'react';
import type { Page, Portfolio, StockSummary, Trade } from '@wolfie-lists/shared/wolfiehood';
import { api, apiPath } from './api';
import { money, number, percent } from './format';
import PageHeading from './PageHeading';
import Dialog from './Dialog';
import TradeDialog from './TradeDialog';
import { Pagination, StockLink } from './MarketsPage';
import { useLoad } from './useLoad';

function changeClass(value: number | null) {
    if (value === null || value === 0) return undefined;
    return value > 0 ? 'change-positive' : 'change-negative';
}

export default function PortfolioPage() {
    const portfolio = useLoad<Portfolio>('/portfolio');
    const [page, setPage] = useState(1);
    const paged = useLoad<Page<Trade>>(page > 1 ? apiPath('/portfolio/trades', { page }) : null);
    const [selling, setSelling] = useState<StockSummary | null>(null);
    const [confirm, setConfirm] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const data = portfolio.data;
    const history = page === 1 && data ? {
        items: data.trades, page: 1, pageSize: data.tradePageSize, total: data.tradeTotal
    } : paged.data;

    function refresh(message: string) {
        setPage(1);
        portfolio.refresh();
        setNotice(message);
    }

    async function reset() {
        setPending(true);
        setError('');
        try {
            await api('/portfolio/reset', { method: 'POST' });
            setConfirm(false);
            refresh('Portfolio reset.');
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not reset your portfolio.');
        } finally {
            setPending(false);
        }
    }

    return <>
        <PageHeading title="Portfolio" />
        {notice && <p role="status">{notice}</p>}
        {portfolio.pending && <p role="status">Loading portfolio…</p>}
        {portfolio.error && <p role="alert">{portfolio.error}</p>}
        {data && <>
            <section className="panel">
                <h2>Portfolio Summary</h2>
                <p>Simulated money{data.asOfDate ? ` · Closing prices as of ${data.asOfDate}` : ''}</p>
                <dl className="figures">
                    <div><dt>Cash</dt><dd>{money(data.cash)}</dd></div>
                    <div><dt>Holdings Value</dt><dd>{money(data.holdingsValue)}</dd></div>
                    <div><dt>Equity</dt><dd>{money(data.equity)}</dd></div>
                    <div><dt>Total Return</dt><dd>{percent(data.totalReturn * 100)}</dd></div>
                </dl>
                <button type="button" className="button" onClick={() => { setError(''); setConfirm(true); }}>Start Over</button>
            </section>
            <section className="panel">
                <h2>Holdings</h2>
                {!data.positions.length ? <p>You do not own any stocks yet.</p>
                    : <div className="table-scroll"><table><thead><tr>
                        <th>Symbol</th><th>Shares</th><th>Average cost</th><th>Price</th><th>Day change</th>
                        <th>Market value</th><th>Gain</th><th>Order</th>
                    </tr></thead><tbody>{data.positions.map(item => <tr key={item.stock.id}>
                        <th scope="row"><StockLink symbol={item.stock.symbol} /></th><td>{number(item.shares)}</td>
                        <td>{money(item.averageCost)}</td><td>{money(item.stock.latestPrice)}</td>
                        <td className={changeClass(item.stock.dayChangePercent)}>{percent(item.stock.dayChangePercent)}</td>
                        <td>{money(item.marketValue)}</td><td className={changeClass(item.gain)}>{money(item.gain)}</td>
                        <td><button type="button" onClick={() => setSelling(item.stock)}>Sell</button></td>
                    </tr>)}</tbody></table></div>}
            </section>
            <section className="panel">
                <h2>Trade History</h2>
                {page > 1 && paged.pending && <p role="status">Loading trades…</p>}
                {page > 1 && paged.error && <p role="alert">{paged.error}</p>}
                {history && (history.items.length ? <>
                    <div className="table-scroll"><table><thead><tr><th>Time</th><th>Symbol</th><th>Side</th>
                        <th>Shares</th><th>Fill Price</th><th>Total</th></tr></thead>
                        <tbody>{history.items.map(item => <tr key={item.id}>
                            <td>{new Date(item.executedAt).toLocaleString()}</td><td><StockLink symbol={item.symbol} /></td>
                            <td>{item.side}</td><td>{number(item.shares)}</td><td>{money(item.fillPrice)}</td><td>{money(item.total)}</td>
                        </tr>)}</tbody>
                    </table></div>
                    <Pagination {...history} change={setPage} />
                </> : <p>No trades yet.</p>)}
            </section>
        </>}
        {selling && <TradeDialog stock={selling} initialSide="SELL" cash={data?.cash}
            owned={data?.positions.find(item => item.stock.id === selling.id)?.shares}
            close={() => setSelling(null)} filled={result => {
                setSelling(null);
                refresh(`Order filled at ${money(result.trade.fillPrice)}.`);
            }} />}
        {confirm && <Dialog title="Start Portfolio Over" close={() => { if (!pending) setConfirm(false); }}>
            <p>This clears your holdings and trade history and restores $100,000 in simulated cash.</p>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button type="button" className="button" disabled={pending} onClick={() => setConfirm(false)}>Cancel</button>
                <button type="button" className="button primary" disabled={pending} onClick={reset}>Confirm Reset</button>
            </div>
        </Dialog>}
    </>;
}
