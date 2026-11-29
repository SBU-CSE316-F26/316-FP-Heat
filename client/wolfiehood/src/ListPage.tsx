import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ListDetail } from '@wolfie-lists/shared/wolfiehood';
import { useAuth } from './Auth';
import { api } from './api';
import { useLoad } from './useLoad';
import { money } from './format';
import PageHeading from './PageHeading';
import { StockLink } from './MarketsPage';
import { InvestorLink } from './ListsPage';
import Dialog from './Dialog';

export function ratingLabel(rating: string) {
    return rating.toLowerCase().split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
}

export default function ListPage() {
    const { listId } = useParams();
    const { user } = useAuth();
    const result = useLoad<ListDetail>('/lists/' + encodeURIComponent(listId ?? ''));
    const navigate = useNavigate();
    const [deleting, setDeleting] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const list = result.data;

    async function copy() {
        if (!list) return;
        setPending(true);
        setError('');
        try {
            const draft = await api<ListDetail>(`/lists/${list.id}/copy`, { method: 'POST' });
            navigate(`/lists/${draft.id}`, { state: { edit: true } });
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not copy this list.');
        } finally {
            setPending(false);
        }
    }

    async function remove() {
        if (!list) return;
        setPending(true);
        setError('');
        try {
            await api(`/lists/${list.id}`, { method: 'DELETE' });
            navigate('/lists', { replace: true });
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not delete this list.');
        } finally {
            setPending(false);
        }
    }

    return <>
        <Link to="/lists">Back to Lists</Link>
        <PageHeading title={list?.title ?? 'Recommendation List'} />
        {result.pending && <p role="status">Loading list…</p>}
        {result.error && <p role="alert">{result.error}</p>}
        {error && !deleting && <p role="alert">{error}</p>}
        {list && <section className="panel">
            <p>By <InvestorLink {...list.owner} /></p>
            {list.description && <p>{list.description}</p>}
            <p>{list.likeCount} likes · {list.commentCount} comments</p>
            {user && <div className="form-actions">
                <button type="button" className="button" disabled={pending} onClick={copy}>Copy List</button>
                {user.id === list.owner.id && <button type="button" className="button" disabled={pending}
                    onClick={() => { setError(''); setDeleting(true); }}>Delete List</button>}
            </div>}
            <h2>Recommended Stocks</h2>
            {list.items.length ? <div className="table-scroll"><table>
                <thead><tr><th>Symbol</th><th>Company</th><th>Rating</th><th>Price target</th><th>Note</th></tr></thead>
                <tbody>{list.items.map(item => <tr key={item.id}>
                    <th scope="row"><StockLink symbol={item.symbol} /></th><td>{item.name}</td>
                    <td>{ratingLabel(item.rating)}</td><td>{money(item.targetPrice)}</td><td>{item.note}</td>
                </tr>)}</tbody>
            </table></div> : <p>No stock recommendations yet.</p>}
        </section>}
        {deleting && <Dialog title="Delete List" close={() => { if (!pending) setDeleting(false); }}>
            <p>This permanently deletes the list and its comments and likes.</p>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions"><button type="button" className="button" disabled={pending} onClick={() => setDeleting(false)}>Cancel</button>
                <button type="button" className="button primary" disabled={pending} onClick={remove}>Confirm Delete</button></div>
        </Dialog>}
    </>;
}
