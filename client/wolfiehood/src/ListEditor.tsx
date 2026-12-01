import { useState, type KeyboardEvent } from 'react';
import { RATINGS, type ListDetail, type ListItemInput, type Page, type Rating, type StockSummary } from '@wolfie-lists/shared/wolfiehood';
import { useUndoRedo } from '@/hooks/useUndoRedo';
import { api, apiPath, ApiError, json } from './api';
import Dialog from './Dialog';
import { ratingLabel } from './format';
import { useLoad } from './useLoad';

interface DraftItem {
    stockId: number;
    symbol: string;
    name: string;
    rating: Rating;
    target: string;
    note: string;
}

export default function ListEditor({ list, close, saved }: {
    list: ListDetail; close: () => void; saved: (value: ListDetail) => void;
}) {
    const history = useUndoRedo({
        description: list.description ?? '',
        items: list.items.map(item => ({ stockId: item.stockId, symbol: item.symbol, name: item.name, rating: item.rating,
            target: item.targetPrice == null ? '' : String(item.targetPrice), note: item.note ?? '' }))
    });
    const [lookup, setLookup] = useState('');
    const [selected, setSelected] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const search = useLoad<Page<StockSummary>>(lookup.trim()
        ? apiPath('/stocks', { q: lookup.trim(), sort: 'relevance', pageSize: 20 }) : null);
    const draft = history.present;

    function changeItems(change: (items: DraftItem[]) => DraftItem[]) {
        history.set(current => ({ ...current, items: change(current.items) }));
        setError('');
    }

    function changeItem(index: number, change: Partial<DraftItem>) {
        changeItems(items => items.map((item, i) => i === index ? { ...item, ...change } : item));
    }

    function add() {
        const stock = search.data?.items.find(item => item.id === Number(selected));
        if (!stock) return;
        if (draft.items.some(item => item.stockId === stock.id)) {
            setError('A stock can only appear once in a list.');
            return;
        }
        changeItems(items => [...items, { stockId: stock.id, symbol: stock.symbol, name: stock.name, rating: 'HOLD', target: '', note: '' }]);
        setLookup('');
        setSelected('');
    }

    function move(index: number, direction: number) {
        changeItems(items => {
            const updated = [...items];
            const [item] = updated.splice(index, 1);
            updated.splice(index + direction, 0, item);
            return updated;
        });
    }

    function keyboard(event: KeyboardEvent) {
        if (pending || !(event.metaKey || event.ctrlKey)) return;
        if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); history.undo(); }
        else if (key === 'y' || key === 'z') { event.preventDefault(); history.redo(); }
    }

    async function submit(publish: boolean) {
        setError('');
        const items: ListItemInput[] = [];
        for (const item of draft.items) {
            const value = item.target.trim();
            const targetPrice = value ? Number(value) : null;
            if (targetPrice !== null && (!Number.isFinite(targetPrice) || targetPrice < 0.00000001 || targetPrice >= 1e12)) {
                setError(`Enter a positive target price for ${item.symbol}.`);
                return;
            }
            items.push({ stockId: item.stockId, rating: item.rating, targetPrice, note: item.note, position: items.length });
        }
        if (publish && !items.length) {
            setError('Add at least one stock before publishing.');
            return;
        }
        setPending(true);
        try {
            const path = `/lists/${list.id}${publish ? '/publish' : ''}`;
            saved(await api<ListDetail>(path, json(publish ? 'POST' : 'PATCH', { description: draft.description, items })));
        } catch (failure) {
            setError(failure instanceof ApiError && Object.keys(failure.fields).length
                ? Object.values(failure.fields).join(' ') : failure instanceof Error ? failure.message : 'Could not save this list.');
        } finally {
            setPending(false);
        }
    }

    return <Dialog title="Edit List" close={() => { if (!pending) close(); }}>
        <fieldset className="account-form editor-body" onKeyDown={keyboard} disabled={pending}>
            <label>Description<textarea maxLength={2000} value={draft.description}
                onChange={event => { const text = event.target.value; history.set(current => ({ ...current, description: text })); }} /></label>
            <div className="form-actions">
                <button type="button" disabled={pending || !history.canUndo} onClick={history.undo}>Undo</button>
                <button type="button" disabled={pending || !history.canRedo} onClick={history.redo}>Redo</button>
            </div>
            <div className="editor-stock-search">
                <label>Find stock<input value={lookup} onChange={event => { setLookup(event.target.value); setSelected(''); }} /></label>
                {search.pending && <p role="status">Finding stocks…</p>}
                {search.error && <p role="status">{search.error}</p>}
                {search.data && <div className="form-actions">
                    <label>Stock<select value={selected} onChange={event => setSelected(event.target.value)}>
                        <option value="">Select a stock</option>
                        {search.data.items.map(stock => <option key={stock.id} value={stock.id}>{stock.symbol} · {stock.name}</option>)}
                    </select></label>
                    <button type="button" disabled={!selected || pending} onClick={add}>Add Stock</button>
                </div>}
            </div>
            {draft.items.map((item, index) => <fieldset className="draft-item" key={item.stockId}>
                <legend>{item.symbol}</legend>
                <label>Rating for {item.symbol}<select value={item.rating} onChange={event => changeItem(index, { rating: event.target.value as Rating })}>
                    {RATINGS.map(rating => <option key={rating} value={rating}>{ratingLabel(rating)}</option>)}
                </select></label>
                <label>Target price for {item.symbol}<input type="number" min="0" step="any" value={item.target}
                    onChange={event => changeItem(index, { target: event.target.value })} /></label>
                <label>Note for {item.symbol}<textarea maxLength={1000} value={item.note}
                    onChange={event => changeItem(index, { note: event.target.value })} /></label>
                <div className="form-actions">
                    <button type="button" aria-label={`Move ${item.symbol} up`} disabled={pending || index === 0} onClick={() => move(index, -1)}>Move up</button>
                    <button type="button" aria-label={`Move ${item.symbol} down`} disabled={pending || index === draft.items.length - 1}
                        onClick={() => move(index, 1)}>Move down</button>
                    <button type="button" aria-label={`Remove ${item.symbol}`} disabled={pending}
                        onClick={() => changeItems(items => items.filter(stock => stock.stockId !== item.stockId))}>Remove</button>
                </div>
            </fieldset>)}
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button className="button" type="button" disabled={pending} onClick={close}>Cancel</button>
                <button className="button" type="button" disabled={pending} onClick={() => void submit(false)}>Save Draft</button>
                <button className="button primary" type="button" disabled={pending} onClick={() => void submit(true)}>Publish</button>
            </div>
        </fieldset>
    </Dialog>;
}
