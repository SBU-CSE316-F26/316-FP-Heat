import type { FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import type { MarketOverview, Page, StockSummary } from '@wolfie-lists/shared/wolfiehood';
import { apiPath } from './api';
import { changeClass, money, number, percent } from './format';
import PageHeading from './PageHeading';
import { useLoad } from './useLoad';

export function StockLink({ symbol }: { symbol: string }) {
    return <Link to={`/stocks/${encodeURIComponent(symbol)}`}>{symbol}</Link>;
}

export function Pagination({ page, pageSize, total, change }: {
    page: number; pageSize: number; total: number; change: (page: number) => void;
}) {
    const last = Math.max(1, Math.ceil(total / pageSize));
    return <div className="pagination">
        <button type="button" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
        <span>Page {page} of {last} · {number(total)} results</span>
        <button type="button" disabled={page >= last} onClick={() => change(page + 1)}>Next</button>
    </div>;
}

function StocksTable({ stocks }: { stocks: StockSummary[] }) {
    if (!stocks.length) return <p>No stocks found.</p>;
    return <div className="table-scroll"><table>
        <thead><tr><th scope="col">Symbol</th><th scope="col">Company</th><th scope="col">Price</th>
            <th scope="col">Day change</th><th scope="col">Volume</th></tr></thead>
        <tbody>{stocks.map(stock => <tr key={stock.id}>
            <th scope="row"><StockLink symbol={stock.symbol} /></th><td>{stock.name}</td>
            <td>{money(stock.latestPrice)}</td>
            <td className={changeClass(stock.dayChangePercent)}>{percent(stock.dayChangePercent)}</td>
            <td>{number(stock.volume)}</td>
        </tr>)}</tbody>
    </table></div>;
}

const sortOptions = [
    ['symbol:asc', 'Symbol A–Z'], ['symbol:desc', 'Symbol Z–A'], ['name:asc', 'Company A–Z'], ['name:desc', 'Company Z–A'],
    ['price:desc', 'Price high to low'], ['price:asc', 'Price low to high'],
    ['dayChange:desc', 'Day change high to low'], ['dayChange:asc', 'Day change low to high'],
    ['volume:desc', 'Volume high to low'], ['volume:asc', 'Volume low to high']
];

function SearchStocks() {
    const [location, setLocation] = useSearchParams();
    const { key } = useLocation();
    const names = ['q', 'index', 'sector', 'type', 'minPrice', 'maxPrice'] as const;
    const active = Object.fromEntries(names.map(name => [name, location.get(name) ?? '']));
    const sort = location.get('sort') ?? 'symbol';
    const order = location.get('order') ?? 'asc';
    const page = location.get('page') ?? '1';
    const stocks = useLoad<Page<StockSummary>>(apiPath('/stocks', { ...active, sort, order, page }));
    const sectors = useLoad<string[]>('/markets/sectors');

    function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = new URLSearchParams({ view: 'search', sort, order });
        for (const name of names) {
            const value = String(data.get(name) ?? '').trim();
            if (value) next.set(name, value);
        }
        setLocation(next);
    }

    function sortBy(value: string) {
        const [nextSort, nextOrder] = value.split(':');
        const next = new URLSearchParams(location);
        next.set('sort', nextSort);
        next.set('order', nextOrder);
        next.delete('page');
        setLocation(next);
    }

    return <section className="panel">
        <h2>Find Stocks</h2>
        <form className="filter-grid" onSubmit={search} key={key}>
            <label>Symbol or company<input name="q" defaultValue={active.q} /></label>
            <label>Index<select name="index" defaultValue={active.index}>
                <option value="">All indexes</option><option value="SP500">S&amp;P 500</option>
                <option value="DOW30">Dow 30</option><option value="NASDAQ">NASDAQ</option>
            </select></label>
            <label>Sector<select name="sector" defaultValue={active.sector} key={sectors.data?.join('|')}>
                <option value="">All sectors</option>{sectors.data?.map(sector => <option key={sector}>{sector}</option>)}
            </select></label>
            <label>Type<select name="type" defaultValue={active.type}>
                <option value="">All types</option><option value="STOCK">Stock</option><option value="ETF">ETF</option>
            </select></label>
            <label>Minimum price<input type="number" min="0" step="any" name="minPrice" defaultValue={active.minPrice} /></label>
            <label>Maximum price<input type="number" min="0" step="any" name="maxPrice" defaultValue={active.maxPrice} /></label>
            <div className="form-actions"><button type="submit" className="button primary">Search</button>
                <button type="button" className="button" onClick={() => setLocation({ view: 'search' })}>Clear</button></div>
        </form>
        <label className="sort-control">Sort by <select value={`${sort}:${order}`} onChange={event => sortBy(event.target.value)}>
            {sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {stocks.pending && <p role="status">Loading stocks…</p>}
        {stocks.error && <p role="alert">{stocks.error}</p>}
        {stocks.data && <>
            <StocksTable stocks={stocks.data.items} />
            <Pagination {...stocks.data} change={value => {
                const next = new URLSearchParams(location);
                next.set('page', String(value));
                setLocation(next);
            }} />
        </>}
    </section>;
}

function Overview() {
    const { data, pending, error } = useLoad<MarketOverview>('/markets/overview');
    if (pending) return <p role="status">Loading market overview…</p>;
    if (!data) return <section className="panel"><h2>Market Overview</h2><p role="status">{error}</p></section>;
    return <>
        <section className="panel">
            <h2>Market Overview</h2>
            <p>Closing data as of {data.asOfDate}. {data.simulatedDataNotice}</p>
            <div className="market-grid">{data.indexCards.map(card => <article key={card.name}>
                <h3>{{ SP500: 'S&P 500', DOW30: 'Dow 30', NASDAQ: 'NASDAQ' }[card.name] ?? card.name}</h3>
                <p>{money(card.equalWeightValue)} equal-weight average</p>
                <p><span className={changeClass(card.dayChange)}>{percent(card.dayChange)}</span> · {card.advancers} up · {card.decliners} down</p>
            </article>)}</div>
            <h3 id="market-sectors">Sectors</h3>
            {data.sectors.length ? <div className="table-scroll"><table aria-labelledby="market-sectors">
                <thead><tr><th scope="col">Sector</th><th scope="col">Stocks</th><th scope="col">Day change</th></tr></thead>
                <tbody>{data.sectors.map(item => <tr key={item.sector}>
                    <th scope="row">{item.sector}</th><td>{number(item.stockCount)}</td>
                    <td className={changeClass(item.dayChangePercent)}>{percent(item.dayChangePercent)}</td>
                </tr>)}</tbody>
            </table></div>
                : <p>No sector prices available.</p>}
        </section>
        <div className="market-grid">
            {([
                ['S&P 500 Gainers', data.topGainers], ['S&P 500 Losers', data.topLosers]
            ] as const).map(([heading, stocks]) => <section className="panel" key={heading}>
                <h2>{heading}</h2>
                {stocks.length ? <ul className="movers">{stocks.map(stock => <li key={stock.id}>
                    <StockLink symbol={stock.symbol} />
                    <span className={changeClass(stock.dayChangePercent)}>{percent(stock.dayChangePercent)}</span>
                </li>)}</ul> : <p>No matching stocks.</p>}
            </section>)}
            <section className="panel">
                <h2 id="most-active">Most Active</h2>
                {data.mostActive.length ? <div className="table-scroll"><table aria-labelledby="most-active">
                    <thead><tr><th scope="col">Symbol</th><th scope="col">Close</th>
                        <th scope="col">Day change</th><th scope="col">Volume</th></tr></thead>
                    <tbody>{data.mostActive.map(stock => <tr key={stock.id}>
                        <th scope="row"><StockLink symbol={stock.symbol} /></th><td>{money(stock.latestPrice)}</td>
                        <td className={changeClass(stock.dayChangePercent)}>{percent(stock.dayChangePercent)}</td>
                        <td>{number(stock.volume)}</td>
                    </tr>)}</tbody>
                </table></div> : <p>No matching stocks.</p>}
            </section>
        </div>
    </>;
}

export default function MarketsPage() {
    const [params, setParams] = useSearchParams();
    const view = params.get('view');
    const searching = view === 'search' || (view === null && params.size > 0);

    function setView(value: 'overview' | 'search') {
        const next = new URLSearchParams(params);
        next.set('view', value);
        setParams(next);
    }

    return <>
        <PageHeading title="Markets" />
        <div className="market-tabs">
            <button className="button" type="button" aria-pressed={!searching} onClick={() => setView('overview')}>Overview</button>
            <button className="button" type="button" aria-pressed={searching} onClick={() => setView('search')}>Stock Search</button>
        </div>
        {searching ? <SearchStocks /> : <Overview />}
    </>;
}
