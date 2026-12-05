import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type { StockType } from '@wolfie-lists/shared/wolfiehood';
import { dow30, parseSp500, sp500Url } from './universeSources';
import { query, withTransaction } from '../../db';

interface Constituent {
    symbol: string;
    name: string;
    exchange?: string;
    sector?: string;
    type?: StockType;
}

interface StockInput extends Constituent {
    type: StockType;
    is_sp500: boolean;
    is_dow30: boolean;
    is_nasdaq: boolean;
}

export const otherListedUrl = 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt';
export const nasdaqUrl = 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt';

export function stockSymbol(value: string): string {
    return value.trim().toUpperCase().replace(/-/g, '.');
}

const exchanges: Record<string, string> = {
    A: 'NYSE American', N: 'NYSE', P: 'NYSE Arca', Z: 'Cboe BZX', V: 'IEX', F: 'TXSE'
};

function parseDirectory(text: string, other: boolean): StockInput[] {
    const [heading, ...lines] = text.trim().split(/\r?\n/);
    const fields = heading.replace(/^\uFEFF/, '').split('|');
    const positions = [other ? 'ACT Symbol' : 'Symbol', 'Security Name', 'Test Issue', 'ETF', ...(other ? ['Exchange'] : [])].map(name => fields.indexOf(name));
    if (positions.some(index => index < 0)) throw new Error('Unexpected Nasdaq symbol directory header.');
    const [ticker, company, testIssue, etf, market] = positions;
    const stocks: StockInput[] = [];
    for (const line of lines) {
        if (!line || line.startsWith('File Creation Time:')) continue;
        const values = line.split('|');
        if (values[testIssue] === 'Y') continue;
        if (values[testIssue] !== 'N') throw new Error('Invalid test issue marker in symbol directory.');
        if (!values[ticker] || !values[company] || !['N', 'Y'].includes(values[etf])) {
            throw new Error('Invalid Nasdaq symbol directory row.');
        }
        const exchange = other ? exchanges[values[market]] : 'NASDAQ';
        if (!exchange) throw new Error('Unknown exchange code: ' + values[market]);
        stocks.push({
            symbol: stockSymbol(values[ticker]), name: values[company].trim(), exchange,
            type: values[etf] === 'Y' ? 'ETF' : 'STOCK', is_sp500: false, is_dow30: false, is_nasdaq: !other
        });
    }
    if (!stocks.length) throw new Error('Nasdaq directory contained no securities.');
    return stocks;
}

export const parseNasdaq = (text: string) => parseDirectory(text, false);
export const parseOtherListed = (text: string) => parseDirectory(text, true);

export async function syncUniverse(directory: string, constituents: unknown, otherDirectory?: string) {
    if (!constituents || typeof constituents !== 'object') throw new Error('Supply S&P 500 and Dow 30 constituent arrays.');
    const input = constituents as { sp500?: unknown; dow30?: unknown; metadata?: unknown };
    const build = new Map(parseNasdaq(directory).map(row => [row.symbol, row]));
    const others = new Map((otherDirectory === undefined ? [] : parseOtherListed(otherDirectory)).map(row => [row.symbol, row]));
    const members = [['is_sp500', input.sp500], ['is_dow30', input.dow30]] as const;
    for (const [key, list] of members) {
        if (!Array.isArray(list) || !list.length) throw new Error('Each index must have at least one constituent.');
        for (const member of list as Constituent[]) {
            if (typeof member?.symbol !== 'string' || typeof member.name !== 'string' || !member.name.trim()) {
                throw new Error('Each constituent needs a symbol and a name.');
            }
            const symbol = stockSymbol(member.symbol);
            if (!/^[A-Z0-9.$^]{1,20}$/.test(symbol)) throw new Error('Invalid index constituent symbol.');
            const previous = build.get(symbol) ?? others.get(symbol);
            if (otherDirectory !== undefined && !previous) throw new Error('Index member missing from symbol directories: ' + symbol);
            build.set(symbol, {
                symbol, name: member.name,
                exchange: previous?.exchange ?? member.exchange,
                sector: member.sector ?? previous?.sector,
                type: previous?.type ?? member.type ?? 'STOCK',
                is_sp500: previous?.is_sp500 ?? false,
                is_dow30: previous?.is_dow30 ?? false,
                is_nasdaq: previous?.is_nasdaq ?? false,
                [key]: true
            });
        }
    }
    if (Array.isArray(input.metadata)) {
        for (const member of input.metadata as Constituent[]) {
            if (typeof member?.symbol !== 'string') throw new Error('Metadata needs a symbol.');
            const known = build.get(stockSymbol(member.symbol));
            if (known && typeof member.sector === 'string') known.sector = member.sector;
        }
    }
    await withTransaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [7316002]);
        await client.query(`INSERT INTO stocks (symbol, name, exchange, sector, type, is_sp500, is_dow30, is_nasdaq)
            SELECT symbol, name, exchange, sector, type, is_sp500, is_dow30, is_nasdaq
            FROM jsonb_to_recordset($1::jsonb) AS inputs(symbol text, name text, exchange text, sector text,
                type text, is_sp500 boolean, is_dow30 boolean, is_nasdaq boolean)
            ON CONFLICT (symbol) DO UPDATE SET name = excluded.name, exchange = excluded.exchange,
                sector = excluded.sector, type = excluded.type, is_sp500 = excluded.is_sp500,
                is_dow30 = excluded.is_dow30, is_nasdaq = excluded.is_nasdaq, active = true`, [JSON.stringify([...build.values()])]);
        await client.query(`UPDATE stocks SET active = false, is_sp500 = false, is_dow30 = false, is_nasdaq = false
            WHERE active AND NOT (symbol = ANY($1::text[]))`, [[...build.keys()]]);
    });
    return build.size;
}

export async function fetchWithRetry(url: string, headers: Record<string, string>, transport = fetch, delay: (ms: number) => Promise<void> = sleep) {
    for (let attempt = 0; attempt < 4; attempt++) {
        let response: Response;
        try {
            response = await transport(url, { headers, signal: AbortSignal.timeout(30000) });
        } catch {
            if (attempt === 3) throw new Error('Market data service did not respond.');
            await delay(1000 * 2 ** attempt);
            continue;
        }
        if (response.ok) return response;
        if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 3) {
            throw new Error(`Market data request failed (HTTP ${response.status}).`);
        }
        const retryAfter = response.headers.get('Retry-After');
        const seconds = Number(retryAfter ?? NaN);
        const backoff = retryAfter && !Number.isFinite(seconds) ? Date.parse(retryAfter) - Date.now() : seconds * 1000;
        await delay(Math.max(Number.isFinite(backoff) ? backoff : 0, 12500 * 2 ** attempt));
    }
    throw new Error('Market data service did not respond.');
}

export async function importUniverse(constituentPath?: string, nasdaqPath?: string, transport = fetch, otherPath?: string) {
    const constituents = constituentPath
        ? constituentPath.endsWith('.json') ? JSON.parse(await readFile(constituentPath, 'utf8')) as unknown
            : { sp500: parseSp500(await readFile(constituentPath, 'utf8')), dow30 }
        : { sp500: parseSp500(await (await fetchWithRetry(sp500Url, {}, transport)).text()), dow30 };
    const directory = nasdaqPath ? await readFile(nasdaqPath, 'utf8')
        : await (await fetchWithRetry(nasdaqUrl, {}, transport)).text();
    const others = otherPath ? await readFile(otherPath, 'utf8')
        : await (await fetchWithRetry(otherListedUrl, {}, transport)).text();
    return syncUniverse(directory, constituents, others);
}

interface DailyBar {
    T: string;
    o: number;
    h: number;
    l: number;
    c: number;
    v: number;
}

export function calendarDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use YYYY-MM-DD for price dates.');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('Invalid price date.');
    return date;
}

export async function importPrices(options: {
    from: string; through: string; key: string; transport?: typeof fetch;
    delay?: (ms: number) => Promise<void>; pace?: number;
}) {
    const date = calendarDate(options.from);
    const through = calendarDate(options.through);
    if (date > through) throw new Error('The start date must not be after the end date.');
    const stocks = await query<{ symbol: string; id: number }>('SELECT symbol, id FROM stocks WHERE active ORDER BY symbol');
    if (!stocks.length) throw new Error('Import the stock universe first.');
    const bySymbol = new Map(stocks.map(row => [row.symbol, row.id]));
    const days = await query<{ trading_date: string }>(
        'SELECT trading_date FROM price_import_days WHERE trading_date BETWEEN $1 AND $2', [options.from, options.through]
    );
    const complete = new Set(days.map(row => row.trading_date));
    const delay = options.delay ?? sleep;
    let dayCount = 0;
    let rows = 0;
    for (; date <= through; date.setUTCDate(date.getUTCDate() + 1)) {
        const day = date.toISOString().slice(0, 10);
        if (complete.has(day)) continue;
        if (dayCount) await delay(options.pace ?? 12500);
        const path = `https://api.massive.com/v2/aggs/grouped/locale/us/market/stocks/${day}?adjusted=true&include_otc=false`;
        const response = await fetchWithRetry(path, { Authorization: 'Bearer ' + options.key }, options.transport, delay);
        const body = await response.json() as { status?: string; resultsCount?: number; results?: DailyBar[] };
        if (!['OK', 'DELAYED'].includes(body.status ?? '') || (!Array.isArray(body.results) && body.resultsCount !== 0)) {
            throw new Error(`Unexpected grouped-price payload for ${day}.`);
        }
        const selected: { stock_id: number; o: number; h: number; l: number; c: number; v: number }[] = [];
        for (const bar of body.results ?? []) {
            if (typeof bar?.T !== 'string') throw new Error(`Invalid ticker for ${day}.`);
            // Massive tickers are case-sensitive: BCPC and BCpC are different securities.
            const id = bySymbol.get(bar.T);
            if (id === undefined) continue;
            if (![bar.o, bar.h, bar.l, bar.c, bar.v].every(Number.isFinite) || bar.l <= 0 || bar.l > Math.min(bar.o, bar.c)
                || bar.h < Math.max(bar.o, bar.c) || bar.v < 0 || !Number.isSafeInteger(Math.round(bar.v))) {
                throw new Error(`Invalid price for ${bar.T} on ${day}.`);
            }
            selected.push({ stock_id: id, o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: Math.round(bar.v) });
        }
        await withTransaction(async client => {
            await client.query('SELECT pg_advisory_xact_lock($1)', [7316003]);
            await client.query(`INSERT INTO stock_prices (stock_id, trading_date, open, high, low, close, volume)
                SELECT stock_id, $2::date, o, h, l, c, v
                FROM jsonb_to_recordset($1::jsonb) AS bars(stock_id int, o numeric, h numeric, l numeric, c numeric, v bigint)
                ON CONFLICT (stock_id, trading_date) DO UPDATE SET open = excluded.open, high = excluded.high,
                low = excluded.low, close = excluded.close, volume = excluded.volume`, [JSON.stringify(selected), day]);
            await client.query(`INSERT INTO price_import_days VALUES ($1,$2)
                ON CONFLICT (trading_date) DO UPDATE SET price_count = excluded.price_count`, [day, selected.length]);
        });
        dayCount++;
        rows += selected.length;
    }
    return { days: dayCount, rows };
}
