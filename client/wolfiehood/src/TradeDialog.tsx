import { useState, type FormEvent } from 'react';
import type { Portfolio, StockSummary, TradeResult, TradeSide } from '@wolfie-lists/shared/wolfiehood';
import { api, json } from './api';
import Dialog from './Dialog';
import { money } from './format';
import { useLoad } from './useLoad';

export default function TradeDialog({ stock, initialSide = 'BUY', cash, owned, close, filled }: {
    stock: StockSummary; initialSide?: TradeSide; cash?: number; owned?: number;
    close: () => void; filled: (result: TradeResult) => void;
}) {
    const [side, setSide] = useState<TradeSide>(initialSide);
    const [quantity, setQuantity] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const portfolio = useLoad<Portfolio>(cash === undefined ? '/portfolio' : null);
    const availableCash = cash ?? portfolio.data?.cash;
    const ownedShares = owned ?? portfolio.data?.positions.find(item => item.stock.id === stock.id)?.shares ?? 0;
    const shares = Number(quantity);
    const validShares = /^[1-9]\d*$/.test(quantity) && shares <= 2147483647;

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!validShares || pending) return;
        setPending(true);
        setError('');
        try {
            const result = await api<TradeResult>('/trades', json('POST', { stockId: stock.id, side, shares }));
            filled(result);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not place the order.');
        } finally {
            setPending(false);
        }
    }

    return <Dialog title={`Trade ${stock.symbol}`} close={() => { if (!pending) close(); }}>
        <form onSubmit={submit} className="account-form">
            <p>Latest imported close {money(stock.latestPrice)}. Trades use simulated money.</p>
            {portfolio.pending && <p role="status">Loading your cash and holdings…</p>}
            {portfolio.error && <p role="status">{portfolio.error}</p>}
            {availableCash !== undefined && <p>Available cash {money(availableCash)} · Owned shares {ownedShares}</p>}
            <label>Order side<select value={side} onChange={event => setSide(event.target.value as TradeSide)}>
                <option value="BUY">Buy</option><option value="SELL">Sell</option>
            </select></label>
            <label>Shares<input type="number" min="1" step="1" value={quantity} onChange={event => setQuantity(event.target.value)} required /></label>
            <p>Estimated total {money(validShares && stock.latestPrice !== null ? shares * stock.latestPrice : null)}</p>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button className="button primary" type="submit" disabled={pending || !validShares || stock.latestPrice === null}>Place Order</button>
                <button className="button" type="button" disabled={pending} onClick={close}>Cancel</button>
            </div>
        </form>
    </Dialog>;
}
