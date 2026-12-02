import type { FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { InvestorProfile, InvestorRow, Page, TrendingResponse } from '@wolfie-lists/shared/wolfiehood';
import { apiPath } from './api';
import { changeClass, money, number, percent } from './format';
import { InvestorLink, ListCard } from './ListsPage';
import { Pagination, StockLink } from './MarketsPage';
import PageHeading from './PageHeading';
import { useLoad } from './useLoad';

export function TrendingPage() {
    const result = useLoad<TrendingResponse>('/trending');
    return <>
        <PageHeading title="Trending Stocks" />
        {result.pending && <p role="status">Loading trending stocks…</p>}
        {result.error && <p role="alert">{result.error}</p>}
        {result.data && <section className="panel">
            <h2>How the score works</h2>
            <p>{result.data.scoringExplanation}</p>
            <p>Closing prices as of {result.data.asOfDate}</p>
            {result.data.items.length ? <div className="table-scroll"><table>
                <thead><tr><th>Rank</th><th>Symbol</th><th>Score</th><th>Investors</th><th>Bullish</th>
                    <th>Bearish</th><th>Price</th><th>Day change</th></tr></thead>
                <tbody>{result.data.items.map(item => <tr key={item.stock.id}>
                    <td>{item.rank}</td><th scope="row"><StockLink symbol={item.stock.symbol} /></th>
                    <td className={changeClass(item.score)}>{item.score}</td>
                    <td>{item.investorCount}</td><td>{item.bullishCount}</td><td>{item.bearishCount}</td>
                    <td>{money(item.stock.latestPrice)}</td>
                    <td className={changeClass(item.stock.dayChangePercent)}>{percent(item.stock.dayChangePercent)}</td>
                </tr>)}</tbody>
            </table></div> : <p>No published stock opinions yet.</p>}
        </section>}
    </>;
}

const sorts = [
    ['return:desc', 'Total return high to low'], ['return:asc', 'Total return low to high'],
    ['publishedLists:desc', 'Published list count high to low'], ['publishedLists:asc', 'Published list count low to high'],
    ['username:asc', 'Username A–Z'], ['username:desc', 'Username Z–A']
];

export function InvestorsPage() {
    const [params, setParams] = useSearchParams();
    const q = params.get('q') ?? '';
    const sort = params.get('sort') ?? 'return';
    const order = params.get('order') ?? 'desc';
    const page = params.get('page') ?? '1';
    const result = useLoad<Page<InvestorRow>>(apiPath('/investors', { q, sort, order, page }));

    function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setParams({ q: String(new FormData(event.currentTarget).get('q') ?? '').trim(), sort, order });
    }
    return <>
        <PageHeading title="Investors" />
        <section className="panel">
            <h2>Leaderboard</h2>
            <form className="filter-grid" onSubmit={search} key={q}>
                <label>Find investor by username<input name="q" defaultValue={q} /></label>
                <div className="form-actions"><button type="submit" className="button primary">Search</button>
                    <button type="reset" className="button" onClick={() => setParams({})}>Clear</button></div>
            </form>
            <label className="sort-control">Sort by <select value={`${sort}:${order}`} onChange={event => {
                const [selectedSort, selectedOrder] = event.target.value.split(':');
                setParams({ q, sort: selectedSort, order: selectedOrder });
            }}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {result.pending && <p role="status">Loading investors…</p>}
            {result.error && <p role="alert">{result.error}</p>}
            {result.data && <>
                {result.data.items.length ? <div className="table-scroll"><table>
                    <thead><tr><th>Rank</th><th>Username</th><th>Total return</th><th>Published lists</th></tr></thead>
                    <tbody>{result.data.items.map(row => <tr key={row.id}>
                        <td>{number(row.rank)}</td><th scope="row"><InvestorLink {...row} /></th>
                        <td className={row.portfolioPrivate ? undefined : changeClass(row.totalReturn)}>
                            {row.portfolioPrivate ? 'Private' : percent((row.totalReturn ?? 0) * 100)}
                        </td>
                        <td>{row.publishedListCount}</td>
                    </tr>)}</tbody>
                </table></div> : <p>No investors found.</p>}
                <Pagination {...result.data} change={next => setParams({ q, sort, order, page: String(next) })} />
            </>}
        </section>
    </>;
}

export function InvestorPage() {
    const { userId } = useParams();
    const [params, setParams] = useSearchParams();
    const result = useLoad<InvestorProfile>(apiPath('/investors/' + encodeURIComponent(userId ?? ''), { page: params.get('page') ?? '1' }));
    const data = result.data;

    return <>
        <Link to="/investors">Back to Investors</Link>
        <PageHeading title={data?.username ?? 'Investor Profile'} />
        {result.pending && <p role="status">Loading investor profile…</p>}
        {result.error && <p role="alert">{result.error}</p>}
        {data && <>
            <section className="panel">
                {data.avatarUrl && <img className="account-avatar" src={data.avatarUrl} alt="" />}
                {data.totalReturn === null ? <p>This investor has chosen to keep their portfolio private.</p>
                    : <dl className="figures"><div><dt>Total Return</dt>
                        <dd className={changeClass(data.totalReturn)}>{percent(data.totalReturn * 100)}</dd>
                    </div></dl>}
            </section>
            {data.positions && <section className="panel">
                <h2>Holdings</h2>
                {data.positions.length ? <div className="table-scroll"><table>
                    <thead><tr><th>Symbol</th><th>Company</th><th>Shares</th><th>Price</th><th>Market value</th></tr></thead>
                    <tbody>{data.positions.map(position => <tr key={position.stock.id}>
                        <th scope="row"><StockLink symbol={position.stock.symbol} /></th><td>{position.stock.name}</td>
                        <td>{number(position.shares)}</td><td>{money(position.stock.latestPrice)}</td><td>{money(position.marketValue)}</td>
                    </tr>)}</tbody>
                </table></div> : <p>No holdings.</p>}
            </section>}
            <section className="panel">
                <h2>Published Lists</h2>
                {!data.publishedLists.length && <p>No published lists yet.</p>}
                {data.publishedLists.map(item => <ListCard key={item.id} item={item} />)}
                <Pagination page={data.publishedPage} pageSize={data.publishedPageSize} total={data.publishedListCount}
                    change={next => setParams({ page: String(next) })} />
            </section>
        </>}
    </>;
}
