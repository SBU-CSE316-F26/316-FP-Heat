import { setTimeout as sleep } from 'node:timers/promises';
import { query } from '../../db';
import { fetchWithRetry, stockSymbol } from './importMarket';

interface Fact {
    start?: string;
    end: string;
    val: number;
    form: string;
    filed?: string;
}

type Concepts = Record<string, { units?: Record<string, Fact[]> }>;
interface CompanyFacts {
    facts?: { 'us-gaap'?: Concepts; 'ifrs-full'?: Concepts; dei?: Concepts };
}

const fields = {
    revenue: ['USD', true, 'RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'Revenue'],
    netIncome: ['USD', true, 'NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
    eps: ['USD/shares', true, 'EarningsPerShareDiluted', 'DilutedEarningsLossPerShare', 'EarningsPerShareBasic', 'BasicEarningsLossPerShare'],
    assets: ['USD', false, 'Assets'],
    liabilities: ['USD', false, 'Liabilities'],
    equity: ['USD', false, 'StockholdersEquity', 'Equity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
    sharesOutstanding: ['shares', false, 'CommonStockSharesOutstanding', 'EntityCommonStockSharesOutstanding']
} as const;

const annualForms = /^(10-K|20-F|40-F)(\/A)?$/;

export function annualFacts(source: CompanyFacts) {
    const facts = { ...source.facts?.dei, ...source.facts?.['ifrs-full'], ...source.facts?.['us-gaap'] };
    const grouped = Object.entries(fields).map(([field, [unit, duration, ...keys]]) => {
        const candidates = keys.flatMap(key => (facts[key]?.units?.[unit] ?? []).filter(fact => {
            if (!annualForms.test(fact.form) || !Number.isFinite(fact.val) || !/^\d{4}-\d{2}-\d{2}$/.test(fact.end)) return false;
            if (!duration) return !fact.start;
            const days = (Date.parse(fact.end) - Date.parse(fact.start ?? '')) / 86400000;
            return days >= 330 && days <= 400;
        }));
        return { field, candidates };
    });
    const dates = grouped.filter(item => item.field !== 'sharesOutstanding')
        .flatMap(item => item.candidates.map(fact => fact.end)).sort();
    const fiscalEnd = dates.at(-1);
    if (!fiscalEnd) return null;
    const values = Object.fromEntries(grouped.map(({ field, candidates }) => {
        const sameYear = candidates.filter(fact => fact.end === fiscalEnd);
        sameYear.sort((a, b) => (b.filed ?? '').localeCompare(a.filed ?? ''));
        return [field, sameYear[0]?.val ?? null];
    }));
    return { fiscalEnd, ...values } as { fiscalEnd: string } & Record<keyof typeof fields, number | null>;
}

export async function importFundamentals(agent: string, symbol?: string, transport = fetch, delay: (ms: number) => Promise<void> = sleep) {
    if (!/[^@\s]+@[^@\s]+\.[^@\s]+/.test(agent)) throw new Error('Set SEC_USER_AGENT to a name and contact email.');
    const headers = { 'User-Agent': agent, Accept: 'application/json' };
    const listing = await fetchWithRetry('https://www.sec.gov/files/company_tickers.json', headers, transport, delay);
    const records = await listing.json() as Record<string, { ticker: string; cik_str: number }>;
    const ciks = new Map(Object.values(records).map(row => [stockSymbol(row.ticker), row.cik_str]));
    const stocks = await query<{ id: number; symbol: string }>(
        "SELECT id, symbol FROM stocks WHERE active AND type = 'STOCK' AND ($1::text IS NULL OR symbol = $1) ORDER BY symbol",
        [symbol ? stockSymbol(symbol) : null]
    );
    if (!stocks.length) throw new Error('No matching securities. Import the stock universe first.');
    let updated = 0;
    let skipped = 0;
    for (const stock of stocks) {
        const cik = ciks.get(stock.symbol);
        if (!cik) { skipped++; continue; }
        await delay(150);
        const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`;
        let response: Response;
        try {
            response = await fetchWithRetry(url, headers, transport, delay);
        } catch (error) {
            if (error instanceof Error && error.message.includes('HTTP 404')) { skipped++; continue; }
            throw error;
        }
        const row = annualFacts(await response.json() as CompanyFacts);
        if (!row) { skipped++; continue; }
        await query(`INSERT INTO stock_fundamentals (stock_id, fiscal_end, revenue, net_income, eps,
            assets, liabilities, equity, shares_outstanding) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            ON CONFLICT (stock_id, fiscal_end) DO UPDATE SET revenue = excluded.revenue, net_income = excluded.net_income,
            eps = excluded.eps, assets = excluded.assets, liabilities = excluded.liabilities,
            equity = excluded.equity, shares_outstanding = excluded.shares_outstanding`,
            [stock.id, row.fiscalEnd, row.revenue, row.netIncome, row.eps, row.assets, row.liabilities, row.equity, row.sharesOutstanding]);
        updated++;
    }
    return { updated, skipped };
}
