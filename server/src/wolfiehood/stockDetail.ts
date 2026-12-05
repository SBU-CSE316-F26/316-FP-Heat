import { Router } from 'express';
import type { StockDetail, StockIndex } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { positiveId } from './inputs';
import { numeric, quote, type QuoteRow } from './market';
import { stockSymbol } from './data/importMarket';

interface StockRow extends QuoteRow {
    exchange: string | null;
    sector: string | null;
    type: StockDetail['type'];
    is_sp500: boolean;
    is_dow30: boolean;
    is_nasdaq: boolean;
    trading_date: string | null;
    open: string | null;
    high: string | null;
    low: string | null;
}

interface AnnualRow {
    fiscal_end: string;
    currency: string;
    period_start: string | null;
    filed_at: string | null;
    revenue: string | null;
    net_income: string | null;
    eps: string | null;
    assets: string | null;
    liabilities: string | null;
    equity: string | null;
    shares_outstanding: string | null;
}

async function readStock(identifier: string | number): Promise<StockDetail> {
    return withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [row] } = await client.query<StockRow>(
            `SELECT * FROM stock_quotes WHERE ${typeof identifier === 'number' ? 'id' : 'symbol'} = $1`, [identifier]
        );
        if (!row) throw new HttpError(404, 'Stock not found.');
        const { rows: [stats] } = await client.query<{ high: string | null; low: string | null; volume: string | null }>(
            `SELECT max(high) AS high, min(low) AS low,
                    avg(volume) FILTER (WHERE trading_date > $2::date - interval '30 days') AS volume
             FROM stock_prices WHERE stock_id = $1 AND trading_date > $2::date - interval '1 year'`, [row.id, row.trading_date]
        );
        const { rows: history } = await client.query<{ label: string; change: string | null }>(
            `SELECT label, 100 * ($3::numeric / past.close - 1) AS change
             FROM (VALUES ('1W',$2::date-7), ('1M',($2::date-interval '1 month')::date),
                    ('3M',($2::date-interval '3 months')::date), ('6M',($2::date-interval '6 months')::date),
                    ('YTD',date_trunc('year',$2::date)::date-1), ('1Y',($2::date-interval '1 year')::date)) AS ranges(label, cutoff)
             LEFT JOIN LATERAL (SELECT close FROM stock_prices WHERE stock_id = $1 AND trading_date <= cutoff
                                ORDER BY trading_date DESC LIMIT 1) past ON true`, [row.id, row.trading_date, row.latest_price]
        );
        const { rows: [annual] } = await client.query<AnnualRow>(
            'SELECT * FROM stock_fundamentals WHERE stock_id = $1 ORDER BY fiscal_end DESC LIMIT 1', [row.id]
        );
        const { rows: [ratings] } = await client.query<{
            strong_buy: number; buy: number; hold: number; sell: number; strong_sell: number; average: string | null;
        }>(`SELECT count(*) FILTER (WHERE rating='STRONG_BUY')::int AS strong_buy,
                   count(*) FILTER (WHERE rating='BUY')::int AS buy,
                   count(*) FILTER (WHERE rating='HOLD')::int AS hold,
                   count(*) FILTER (WHERE rating='SELL')::int AS sell,
                   count(*) FILTER (WHERE rating='STRONG_SELL')::int AS strong_sell,
                   avg(target_price) AS average
            FROM list_items i JOIN lists l ON l.id=i.list_id
            WHERE i.stock_id=$1 AND l.published_at IS NOT NULL`, [row.id]);
        const eps = numeric(annual?.eps);
        const shares = numeric(annual?.shares_outstanding);
        const current = quote(row);
        const indexes: StockIndex[] = [];
        if (row.is_sp500) indexes.push('SP500');
        if (row.is_dow30) indexes.push('DOW30');
        if (row.is_nasdaq) indexes.push('NASDAQ');
        return {
            ...current, exchange: row.exchange, sector: row.sector, type: row.type, indexes,
            statistics: {
                open: numeric(row.open), dayHigh: numeric(row.high), dayLow: numeric(row.low),
                week52High: numeric(stats.high), week52Low: numeric(stats.low), averageVolume: numeric(stats.volume),
                marketCap: shares !== null && current.latestPrice !== null ? shares * current.latestPrice : null,
                peRatio: annual?.currency === 'USD' && eps !== null && eps > 0 && current.latestPrice !== null ? current.latestPrice / eps : null
            },
            returns: { '1D': current.dayChangePercent, ...Object.fromEntries(history.map(value => [value.label, numeric(value.change)])) },
            fundamentals: annual ? {
                fiscalYear: Number(annual.fiscal_end.slice(0, 4)), currency: annual.currency,
                fiscalEnd: annual.fiscal_end, periodStart: annual.period_start, filedAt: annual.filed_at, revenue: numeric(annual.revenue),
                netIncome: numeric(annual.net_income), eps, assets: numeric(annual.assets),
                liabilities: numeric(annual.liabilities), equity: numeric(annual.equity)
            } : null,
            ratingSummary: { strongBuy: ratings.strong_buy, buy: ratings.buy, hold: ratings.hold, sell: ratings.sell,
                strongSell: ratings.strong_sell, averageTargetPrice: numeric(ratings.average) }
        };
    });
}

const router = Router();
router.get('/stocks/by-symbol/:symbol', async (req, res) => res.json(await readStock(stockSymbol(req.params.symbol))));
router.get('/stocks/:stockId', async (req, res) => res.json(await readStock(positiveId(req.params.stockId))));
export default router;
