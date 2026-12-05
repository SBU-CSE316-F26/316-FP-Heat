import { Router } from 'express';
import type { MarketOverview, Page, StockSummary } from '@wolfie-lists/shared/wolfiehood';
import { query, withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { InvalidFields } from './errors';
import { enumValue, pageValues, searchValue } from './inputs';

export interface QuoteRow {
    id: number;
    symbol: string;
    name: string;
    latest_price: string | null;
    day_change: string | null;
    day_change_percent: string | null;
    volume: string | null;
}

export function numeric(value: string | number | null | undefined) {
    return value == null ? null : Number(value);
}

export function quote(row: QuoteRow): StockSummary {
    return {
        id: row.id, symbol: row.symbol, name: row.name,
        latestPrice: numeric(row.latest_price), dayChange: numeric(row.day_change),
        dayChangePercent: numeric(row.day_change_percent), volume: numeric(row.volume)
    };
}

const stockColumns = { symbol: 'symbol', name: 'lower(name)', price: 'latest_price', dayChange: 'day_change_percent', volume: 'volume' } as const;
const stockSorts = ['symbol', 'name', 'price', 'dayChange', 'volume', 'relevance'] as const;
const indexes = { SP500: 'is_sp500', DOW30: 'is_dow30', NASDAQ: 'is_nasdaq' } as const;

function optionalPrice(value: unknown, name: string) {
    if (value === undefined) return null;
    if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value))) return Number(value);
    throw new InvalidFields({ [name]: 'Enter a nonnegative price.' });
}

const router = Router();

router.get('/stocks', async (req, res) => {
    const q = searchValue(req.query.q, 'q');
    const sector = searchValue(req.query.sector, 'sector');
    const membership = enumValue(req.query.index, ['', 'SP500', 'DOW30', 'NASDAQ'] as const, 'index', '');
    const type = enumValue(req.query.type, ['', 'STOCK', 'ETF'] as const, 'type', '');
    const sort = enumValue(req.query.sort, stockSorts, 'sort', 'symbol');
    const order = enumValue(req.query.order, ['asc', 'desc'] as const, 'order', 'asc');
    const matchPriority = sort === 'relevance' ? `CASE
        WHEN lower(symbol) = lower($1) THEN 0
        WHEN strpos(lower(symbol), lower($1)) = 1 THEN 1
        ELSE 2 END, ` : '';
    const sortColumn = sort === 'relevance' ? 'symbol' : stockColumns[sort];
    const min = optionalPrice(req.query.minPrice, 'minPrice');
    const max = optionalPrice(req.query.maxPrice, 'maxPrice');
    if (min !== null && max !== null && min > max) throw new InvalidFields({ maxPrice: 'Maximum price must be at least the minimum.' });
    const { page, pageSize, offset } = pageValues({ pageSize: '25', ...req.query });
    const clauses = `FROM stock_quotes WHERE active
        AND ($1 = '' OR strpos(lower(symbol), lower($1)) > 0 OR strpos(lower(name), lower($1)) > 0)
        AND ($2 = '' OR lower(sector) = lower($2))
        AND ($3 = '' OR type = $3)
        AND ($4::numeric IS NULL OR latest_price >= $4)
        AND ($5::numeric IS NULL OR latest_price <= $5)
        ${membership ? 'AND ' + indexes[membership] : ''}`;
    const values = [q, sector, type, min, max];
    const result = await withTransaction(async (client): Promise<Page<StockSummary>> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [count] } = await client.query<{ total: number }>(`SELECT count(*)::int AS total ${clauses}`, values);
        const { rows } = await client.query<QuoteRow>(`SELECT * ${clauses}
            ORDER BY ${matchPriority}(latest_price IS NULL), ${sortColumn} ${order} NULLS LAST, symbol ASC LIMIT $6 OFFSET $7`, [...values, pageSize, offset]);
        return { items: rows.map(quote), page, pageSize, total: count.total };
    });
    res.json(result);
});

router.get('/markets/overview', async (_req, res) => {
    const overview = await withTransaction(async (client): Promise<MarketOverview> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [latest] } = await client.query<{ date: string | null }>('SELECT max(trading_date)::text AS date FROM stock_prices');
        if (!latest.date) throw new HttpError(503, 'No market prices have been imported yet.');
        const { rows } = await client.query<QuoteRow & {
            sector: string | null; is_sp500: boolean; is_dow30: boolean; is_nasdaq: boolean;
        }>('SELECT * FROM stock_quotes WHERE trading_date = $1 AND active', [latest.date]);
        const indexCards = Object.entries(indexes).map(([name, column]) => {
            const members = rows.filter(row => row[column]);
            const changed = members.filter(row => row.day_change_percent !== null);
            return {
                name, equalWeightValue: members.reduce((sum, row) => sum + Number(row.latest_price), 0) / (members.length || 1),
                dayChange: changed.reduce((sum, row) => sum + Number(row.day_change_percent), 0) / (changed.length || 1),
                advancers: changed.filter(row => Number(row.day_change) > 0).length,
                decliners: changed.filter(row => Number(row.day_change) < 0).length
            };
        });
        const sectorPrices = new Map<string, number[]>();
        for (const row of rows) {
            if (!row.sector || row.day_change_percent === null) continue;
            const entries = sectorPrices.get(row.sector) ?? [];
            entries.push(Number(row.day_change_percent));
            sectorPrices.set(row.sector, entries);
        }
        const sectors = Array.from(sectorPrices, ([sector, changes]) => ({
            sector, stockCount: changes.length,
            dayChangePercent: changes.reduce((sum, number) => sum + number, 0) / changes.length
        })).sort((a, b) => a.sector.localeCompare(b.sector));
        const change = (row: QuoteRow) => Number(row.day_change_percent);
        const sp500 = rows.filter(row => row.is_sp500 && row.day_change_percent !== null);
        const topGainers = sp500.filter(row => change(row) > 0)
            .sort((a, b) => change(b) - change(a) || a.symbol.localeCompare(b.symbol)).slice(0, 5).map(quote);
        const topLosers = sp500.filter(row => change(row) < 0)
            .sort((a, b) => change(a) - change(b) || a.symbol.localeCompare(b.symbol)).slice(0, 5).map(quote);
        const mostActive = rows.sort((a, b) => Number(b.volume) - Number(a.volume) || a.symbol.localeCompare(b.symbol))
            .slice(0, 5).map(quote);
        return { asOfDate: latest.date, simulatedDataNotice: 'Trading uses simulated money.',
            indexCards, sectors, topGainers, topLosers, mostActive };
    });
    res.json(overview);
});

router.get('/markets/sectors', async (_req, res) => {
    const rows = await query<{ sector: string }>('SELECT DISTINCT sector FROM stocks WHERE active AND sector IS NOT NULL ORDER BY sector');
    res.json(rows.map(row => row.sector));
});

export default router;
