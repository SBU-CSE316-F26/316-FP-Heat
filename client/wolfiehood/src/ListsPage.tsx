import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { ListDetail, ListSummary, Page } from '@wolfie-lists/shared/wolfiehood';
import { api, apiPath, json } from './api';
import { useAuth } from './Auth';
import { useLoad } from './useLoad';
import PageHeading from './PageHeading';
import { Pagination, StockLink } from './MarketsPage';

const sorts = [
    ['date', 'Date'], ['likes', 'Likes'], ['comments', 'Comments'],
    ['owner', 'Owner'], ['stockCount', 'Stock count']
] as const;

export function InvestorLink({ id, username, avatarUrl }: ListSummary['owner']) {
    return <Link className="investor-link" to={`/investors/${id}`}>
        {avatarUrl && <img src={avatarUrl} alt="" />}{username}
    </Link>;
}

export function ListCard({ item }: { item: ListSummary }) {
    return <article className="panel list-card">
        <h3><Link to={`/lists/${item.id}`}>{item.title}</Link></h3>
        <p>By <InvestorLink {...item.owner} /></p>
        {item.description && <p>{item.description}</p>}
        {item.stockPreview.length > 0 && <ul className="stock-preview">{item.stockPreview.map(symbol =>
            <li key={symbol}><StockLink symbol={symbol} /></li>)}</ul>}
        <p>{item.stockCount} stocks · {item.likeCount} likes · {item.commentCount} comments</p>
    </article>;
}

export default function ListsPage() {
    const { user } = useAuth();
    const [params, setParams] = useSearchParams();
    const owner = params.get('owner') ?? '';
    const symbol = params.get('symbol') ?? '';
    const published = params.get('published') ?? '';
    const sort = params.get('sort') ?? 'date';
    const order = params.get('order') ?? 'desc';
    const page = params.get('page') ?? '1';
    const results = useLoad<Page<ListSummary>>(apiPath('/lists', { owner, symbol, published, sort, order, page }));
    const navigate = useNavigate();
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');

    async function create() {
        setCreating(true);
        setError('');
        try {
            const result = await api<ListDetail>('/lists', json('POST', {}));
            navigate(`/lists/${result.id}`, { state: { edit: true } });
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not create a list.');
        } finally {
            setCreating(false);
        }
    }

    function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setParams({ owner: String(data.get('owner') ?? ''), symbol: String(data.get('symbol') ?? ''), sort, order });
    }

    return <>
        <PageHeading title="Recommendation Lists" />
        <section className="panel">
            <h2>Find Lists</h2>
            {user && <button type="button" className="button primary" disabled={creating} onClick={create}>Create List</button>}
            {error && <p role="alert">{error}</p>}
            <form className="filter-grid" onSubmit={search} key={owner + '|' + symbol}>
                <label>Owner username<input name="owner" defaultValue={owner} /></label>
                <label>Contains symbol<input name="symbol" defaultValue={symbol} /></label>
                <div className="form-actions"><button type="submit" className="button">Search</button>
                    <button type="reset" className="button" onClick={() => setParams({})}>Clear</button></div>
            </form>
            <label className="sort-control">Sort by <select value={`${sort}:${order}`} onChange={event => {
                const [newSort, newOrder] = event.target.value.split(':');
                setParams({ owner, symbol, published, sort: newSort, order: newOrder });
            }}>
                {sorts.flatMap(([key, label]) => [
                    <option key={key + ':desc'} value={key + ':desc'}>{label} descending</option>,
                    <option key={key + ':asc'} value={key + ':asc'}>{label} ascending</option>
                ])}
            </select></label>
        </section>
        {results.pending && <p role="status">Loading lists…</p>}
        {results.error && <p role="alert">{results.error}</p>}
        {results.data && <>
            {!results.data.items.length && <p>No recommendation lists found.</p>}
            {results.data.items.map(item => <ListCard key={item.id} item={item} />)}
            <Pagination {...results.data} change={value => setParams({ owner, symbol, published, sort, order, page: String(value) })} />
        </>}
    </>;
}
