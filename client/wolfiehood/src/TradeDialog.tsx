import { useState, type FormEvent } from 'react';
import type { StockSummary, TradeResult, TradeSide } from '@wolfie-lists/shared/wolfiehood';
import { api, json } from './api';
import Dialog from './Dialog';
import { money } from './format';

export default function TradeDialog({ stock, initialSide = 'BUY', cash, owned, close, filled }: {
    stock: StockSummary; initialSide?: TradeSide; cash?: number; owned?: number;
    close: () => void; filled: (result: TradeResult) => void;
}) {
    const [side, setSide] = useState<TradeSide>(initialSide);
    const [quantity, setQuantity] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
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
            {cash !== undefined && <p>Available cash {money(cash)} · Owned shares {owned ?? 0}</p>}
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
