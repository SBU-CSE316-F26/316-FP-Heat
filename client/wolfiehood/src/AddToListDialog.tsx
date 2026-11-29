import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { RATINGS, type ListDetail, type ListSummary, type Page, type Rating, type StockSummary } from '@wolfie-lists/shared/wolfiehood';
import { api, apiPath, ApiError, json } from './api';
import Dialog from './Dialog';
import { ratingLabel } from './format';
import { useLoad } from './useLoad';

export default function AddToListDialog({ stock, close }: { stock: StockSummary; close: () => void }) {
    const navigate = useNavigate();
    const [page, setPage] = useState(1);
    const drafts = useLoad<Page<ListSummary>>(apiPath('/lists', { drafts: 'true', page }));
    const [listId, setListId] = useState('new');
    const [rating, setRating] = useState<Rating>('HOLD');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError('');
        setPending(true);
        try {
            const item = { stockId: stock.id, rating, position: 0 };
            if (listId === 'new') {
                const created = await api<ListDetail>('/lists', json('POST', { items: [item] }));
                navigate(`/lists/${created.id}`);
            } else {
                const draft = await api<ListDetail>(`/lists/${listId}`);
                await api(`/lists/${listId}/items`, json('POST', { ...item, position: draft.items.length }));
                navigate(`/lists/${listId}`);
            }
        } catch (failure) {
            setError(failure instanceof ApiError && Object.keys(failure.fields).length
                ? Object.values(failure.fields).join(' ') : failure instanceof Error ? failure.message : 'Could not add this stock.');
        } finally {
            setPending(false);
        }
    }

    return <Dialog title={`Add ${stock.symbol} to List`} close={() => { if (!pending) close(); }}>
        <form className="account-form" onSubmit={submit}>
            <label>Draft list<select value={listId} onChange={event => setListId(event.target.value)}>
                <option value="new">New Draft</option>
                {drafts.data?.items.map(draft => <option key={draft.id} value={draft.id}>
                    {draft.description || `Draft #${draft.id}`}
                </option>)}
            </select></label>
            {drafts.pending && <p role="status">Loading your drafts…</p>}
            {drafts.error && <p role="status">{drafts.error}</p>}
            {drafts.data && drafts.data.total > drafts.data.pageSize && <div className="form-actions">
                <button type="button" disabled={page <= 1} onClick={() => { setListId('new'); setPage(page - 1); }}>Previous Drafts</button>
                <button type="button" disabled={page * drafts.data.pageSize >= drafts.data.total}
                    onClick={() => { setListId('new'); setPage(page + 1); }}>Next Drafts</button>
            </div>}
            <label>Rating<select value={rating} onChange={event => setRating(event.target.value as Rating)}>
                {RATINGS.map(value => <option key={value} value={value}>{ratingLabel(value)}</option>)}
            </select></label>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button className="button" type="button" disabled={pending} onClick={close}>Cancel</button>
                <button className="button primary" type="submit" disabled={pending}>Add to List</button>
            </div>
        </form>
    </Dialog>;
}
