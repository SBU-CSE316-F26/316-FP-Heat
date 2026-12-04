import { setTimeout as sleep } from 'node:timers/promises';
import { query, withTransaction } from '../../db';
import { fetchWithRetry, stockSymbol } from './importMarket';

const fields = {
    revenue: ['USD', false, 'RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    netIncome: ['USD', false, 'NetIncomeLoss', 'ProfitLoss'],
    eps: ['USD-per-shares', false, 'EarningsPerShareDiluted', 'EarningsPerShareBasic'],
    assets: ['USD', true, 'Assets'],
    liabilities: ['USD', true, 'Liabilities'],
    equity: ['USD', true, 'StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
    sharesOutstanding: ['shares', true, 'CommonStockSharesOutstanding']
} as const;

interface FrameFact {
    cik: number;
    start?: string;
    end: string;
    val: number;
}

type Field = keyof typeof fields;
type AnnualValues = Record<Field, number | null>;
type YearValues = Map<number, Map<string, AnnualValues>>;

function emptyValues(): AnnualValues {
    return { revenue: null, netIncome: null, eps: null, assets: null, liabilities: null, equity: null, sharesOutstanding: null };
}

export async function importFundamentals(
    agent: string, symbol?: string, transport = fetch, delay: (ms: number) => Promise<void> = sleep,
    options: { year?: number; years?: number; asOf?: Date } = {}
) {
    if (!/[^@\s]+@[^@\s]+\.[^@\s]+/.test(agent)) throw new Error('Set SEC_USER_AGENT to a name and contact email.');
    const asOf = options.asOf ?? new Date();
    if (!Number.isFinite(asOf.getTime())) throw new Error('Provide a valid fundamentals cutoff.');
    // SEC frames align by calendar period, not by a company's fiscal-year label.
    // Include the current frame: a September year-end can already have reported.
    const latestYear = options.year ?? asOf.getUTCFullYear();
    const years = options.years ?? 3;
    if (!Number.isInteger(latestYear) || latestYear < 2009 || !Number.isInteger(years) || years < 1 || years > 10) {
        throw new Error('Choose a valid SEC annual frame range.');
    }
    const stocks = await query<{ id: number; symbol: string }>(
        "SELECT id, symbol FROM stocks WHERE active AND type = 'STOCK' AND ($1::text IS NULL OR symbol = $1) ORDER BY symbol",
        [symbol ? stockSymbol(symbol) : null]
    );
    if (!stocks.length) throw new Error('No matching securities. Import the stock universe first.');
    const headers = { 'User-Agent': agent, Accept: 'application/json' };
    const listing = await fetchWithRetry('https://www.sec.gov/files/company_tickers.json', headers, transport, delay);
    const records = await listing.json() as Record<string, { ticker: string; cik_str: number }>;
    const ciks = new Map(Object.values(records).map(row => [stockSymbol(row.ticker), row.cik_str]));
    const wanted = new Set(stocks.map(stock => ciks.get(stock.symbol)).filter((cik): cik is number => cik !== undefined));
    const annual: YearValues = new Map();
    for (let year = latestYear; year > latestYear - years; year--) {
        for (const [field, [unit, instant, ...concepts]] of Object.entries(fields) as [Field, readonly [string, boolean, ...string[]]][]) {
            const periods = instant ? [1, 2, 3, 4].map(quarter => `CY${year}Q${quarter}I`) : [`CY${year}`];
            for (const concept of concepts) {
                for (const period of periods) {
                    await delay(150);
                    let response: Response;
                    try {
                        response = await fetchWithRetry(
                            `https://data.sec.gov/api/xbrl/frames/us-gaap/${concept}/${unit}/${period}.json`,
                            headers, transport, delay
                        );
                    } catch (error) {
                        if (error instanceof Error && error.message.includes('HTTP 404')) continue;
                        throw error;
                    }
                    const payload = await response.json() as { data?: FrameFact[] };
                    if (!Array.isArray(payload.data)) throw new Error('Unexpected SEC frame payload.');
                    for (const fact of payload.data) {
                        if (!wanted.has(fact.cik)) continue;
                        const end = new Date(fact.end + 'T00:00:00Z');
                        if (!Number.isFinite(fact.val) || !Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== fact.end) {
                            throw new Error('Invalid SEC frame fact.');
                        }
                        if (fact.end > asOf.toISOString().slice(0, 10)) continue;
                        if (!instant) {
                            const duration = (end.getTime() - Date.parse(fact.start ?? '')) / 86400000;
                            if (duration < 335 || duration > 395 || !Number.isFinite(duration)) continue;
                        }
                        const dates = annual.get(fact.cik) ?? new Map<string, AnnualValues>();
                        const values = dates.get(fact.end) ?? emptyValues();
                        // Earlier concepts have priority when the SEC exposes the same value under multiple tags.
                        if (values[field] === null) values[field] = fact.val;
                        dates.set(fact.end, values);
                        annual.set(fact.cik, dates);
                    }
                }
            }
        }
    }

    let updated = 0;
    await withTransaction(async client => {
        for (const stock of stocks) {
            const cik = ciks.get(stock.symbol);
            const entries = cik === undefined ? undefined : annual.get(cik);
            const fiscalEnd = [...(entries?.keys() ?? [])].filter(end => {
                const values = entries!.get(end)!;
                return values.revenue !== null || values.netIncome !== null || values.eps !== null;
            }).sort().at(-1);
            if (!fiscalEnd) continue;
            const values = entries!.get(fiscalEnd)!;
            await client.query(`INSERT INTO stock_fundamentals (stock_id, fiscal_end, revenue, net_income, eps,
                assets, liabilities, equity, shares_outstanding) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                ON CONFLICT (stock_id, fiscal_end) DO UPDATE SET revenue = excluded.revenue, net_income = excluded.net_income,
                eps = excluded.eps, assets = excluded.assets, liabilities = excluded.liabilities,
                equity = excluded.equity, shares_outstanding = excluded.shares_outstanding`,
                [stock.id, fiscalEnd, values.revenue, values.netIncome, values.eps, values.assets,
                    values.liabilities, values.equity, values.sharesOutstanding]);
            updated++;
        }
    });
    return { updated, skipped: stocks.length - updated };
}
