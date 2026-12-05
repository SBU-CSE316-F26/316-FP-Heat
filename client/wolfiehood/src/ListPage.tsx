import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { LikeResult, ListDetail } from '@wolfie-lists/shared/wolfiehood';
import { useAuth } from './Auth';
import { api } from './api';
import { useLoad } from './useLoad';
import { money, ratingLabel } from './format';
import PageHeading from './PageHeading';
import { StockLink } from './MarketsPage';
import { InvestorLink } from './ListsPage';
import CommentsSection from './CommentsSection';
import Dialog from './Dialog';
import ListEditor from './ListEditor';

export default function ListPage() {
    const { listId } = useParams();
    const { user } = useAuth();
    const result = useLoad<ListDetail>('/lists/' + encodeURIComponent(listId ?? ''));
    const navigate = useNavigate();
    const location = useLocation();
    const [editId, setEditId] = useState<number | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const list = result.data;

    function closeEditor() {
        setEditId(null);
        if (location.state?.edit) navigate(location.pathname, { replace: true, state: null });
    }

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

    async function toggleLike() {
        if (!list) return;
        setPending(true);
        setError('');
        try {
            const liked = await api<LikeResult>(`/lists/${list.id}/like`, {
                method: list.isLikedByCurrentUser ? 'DELETE' : 'PUT'
            });
            result.replace({ ...list, likeCount: liked.likeCount, isLikedByCurrentUser: liked.likedByCurrentUser });
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not change the like.');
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
            <p>{!user && `${list.likeCount} ${list.likeCount === 1 ? 'like' : 'likes'} · `}{list.commentCount} comments</p>
            {user && <div className="form-actions">
                <button type="button" className="button" aria-pressed={list.isLikedByCurrentUser}
                    disabled={pending} onClick={toggleLike}>
                    {list.isLikedByCurrentUser ? 'Unlike List' : 'Like List'} ({list.likeCount})
                </button>
                {list.canEdit && <button type="button" className="button primary" onClick={() => setEditId(list.id)}>Edit Draft</button>}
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
        {list && <CommentsSection type="lists" id={list.id} key={`comments:${list.id}`} onChanged={result.refresh} />}
        {list?.canEdit && (editId === list.id || location.state?.edit) && <ListEditor key={`editor:${list.id}`} list={list}
            close={closeEditor} saved={value => { result.replace(value); closeEditor(); }} />}
        {deleting && <Dialog title="Delete List" close={() => { if (!pending) setDeleting(false); }}>
            <p>This permanently deletes the list and its comments and likes.</p>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions"><button type="button" className="button" disabled={pending} onClick={() => setDeleting(false)}>Cancel</button>
                <button type="button" className="button primary" disabled={pending} onClick={remove}>Confirm Delete</button></div>
        </Dialog>}
    </>;
}
