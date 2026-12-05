import { useState, type ReactNode } from 'react';
import type { StockDetail } from '@wolfie-lists/shared/wolfiehood';
import { Link, useParams } from 'react-router';
import { useAuth } from './Auth';
import CommentsSection from './CommentsSection';
import AddToListDialog from './AddToListDialog';
import TradeDialog from './TradeDialog';
import { apiPath } from './api';
import { changeClass, money, number, percent } from './format';
import PageHeading from './PageHeading';
import { useLoad } from './useLoad';

function Figures({ values, wide = false }: { values: [string, ReactNode][]; wide?: boolean }) {
    return <dl className={wide ? 'figures figures-wide' : 'figures'}>{values.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl>;
}

export default function StockPage() {
    const { symbol = '' } = useParams();
    const stock = useLoad<StockDetail>('/stocks/by-symbol/' + encodeURIComponent(symbol));
    const data = stock.data;
    const { user } = useAuth();
    const [adding, setAdding] = useState(false);
    const [trading, setTrading] = useState(false);
    const [notice, setNotice] = useState('');

    return <>
        <Link to="/markets">Back to Markets</Link>
        <PageHeading title={data?.symbol ?? symbol.toUpperCase()} />
        {notice && <p role="status">{notice}</p>}
        {stock.pending && <p role="status">Loading stock…</p>}
        {stock.error && <p role="alert">{stock.error}</p>}
        {data && <>
            <section className="panel">
                <h2>{data.name}</h2>
                <p>{[data.exchange, data.sector, data.type, ...data.indexes].filter(Boolean).join(' · ')}</p>
                <Figures values={[
                    ['Latest close', money(data.latestPrice)],
                    ['Day change', <span className={changeClass(data.dayChangePercent)}>{percent(data.dayChangePercent)}</span>],
                    ['Volume', number(data.volume)]
                ]} />
                {data.latestPrice === null && <p>No imported closing price.</p>}
                {user && <div className="form-actions">
                    <button type="button" className="button primary" disabled={data.latestPrice === null}
                        onClick={() => setTrading(true)}>Trade</button>
                    <button type="button" className="button" onClick={() => setAdding(true)}>Add to List</button>
                </div>}
            </section>
            <section className="panel">
                <h2>Statistics</h2>
                <Figures wide values={[
                    ['Open', money(data.statistics.open)], ['Day high', money(data.statistics.dayHigh)],
                    ['Day low', money(data.statistics.dayLow)], ['52-week high', money(data.statistics.week52High)],
                    ['52-week low', money(data.statistics.week52Low)], ['Average volume', number(data.statistics.averageVolume)],
                    ['Market cap', money(data.statistics.marketCap)], ['P/E ratio', number(data.statistics.peRatio)]
                ]} />
            </section>
            <section className="panel">
                <h2>Price Returns</h2>
                <Figures values={Object.entries(data.returns).map(([period, change]) => [
                    period, <span className={changeClass(change)}>{percent(change)}</span>
                ])} />
                {Object.values(data.returns).some(value => value === null) && <p>Some periods have insufficient price history.</p>}
            </section>
            <section className="panel">
                <h2>Annual Fundamentals</h2>
                {data.fundamentals ? <>
                    <p>Reporting currency: {data.fundamentals.currency} · Period ending {data.fundamentals.fiscalEnd}</p>
                    {data.fundamentals.periodStart && <p>Period beginning {data.fundamentals.periodStart}</p>}
                    <Figures wide values={[
                    ['Fiscal year', String(data.fundamentals.fiscalYear)], ['Revenue', money(data.fundamentals.revenue, data.fundamentals.currency)],
                    ['Net income', money(data.fundamentals.netIncome, data.fundamentals.currency)], ['EPS', money(data.fundamentals.eps, data.fundamentals.currency)],
                    ['Assets', money(data.fundamentals.assets, data.fundamentals.currency)], ['Liabilities', money(data.fundamentals.liabilities, data.fundamentals.currency)],
                    ['Equity', money(data.fundamentals.equity, data.fundamentals.currency)]
                ]} />
                    {data.fundamentals.currency !== 'USD' && <p>P/E is unavailable because the report and stock quote use different currencies.</p>}
                </> : <p>No annual fundamentals available.</p>}
            </section>
            <section className="panel">
                <h2>Investor Ratings</h2>
                <Figures values={[
                    ['Strong Buy', number(data.ratingSummary.strongBuy)], ['Buy', number(data.ratingSummary.buy)],
                    ['Hold', number(data.ratingSummary.hold)], ['Sell', number(data.ratingSummary.sell)],
                    ['Strong Sell', number(data.ratingSummary.strongSell)], ['Average target', money(data.ratingSummary.averageTargetPrice)]
                ]} />
                <Link to={apiPath('/lists', { symbol: data.symbol, published: 'true' })}>View published lists for {data.symbol}</Link>
            </section>
            <CommentsSection key={data.id} type="stocks" id={data.id} />
        </>}
        {user && data && adding && <AddToListDialog stock={data} close={() => setAdding(false)} />}
        {user && data && trading && <TradeDialog stock={data}
            close={() => setTrading(false)} filled={result => {
                setTrading(false);
                setNotice(`Order filled at ${money(result.trade.fillPrice)}.`);
                stock.refresh();
            }} />}
    </>;
}
