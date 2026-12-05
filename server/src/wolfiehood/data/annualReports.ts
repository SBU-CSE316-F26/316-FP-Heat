export const annualConcepts = {
    revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet',
        'Revenue', 'RevenueFromContractsWithCustomers', 'SalesRevenueGoodsNet', 'SalesRevenueServicesNet', 'RevenuesNetOfInterestExpense'],
    netIncome: ['NetIncomeLoss', 'ProfitLoss', 'ProfitLossAttributableToOwnersOfParent', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
    eps: ['EarningsPerShareDiluted', 'DilutedEarningsLossPerShare', 'EarningsPerShareBasic', 'BasicEarningsLossPerShare'],
    assets: ['Assets'], liabilities: ['Liabilities'],
    equity: ['StockholdersEquity', 'Equity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'EquityAttributableToOwnersOfParent'],
    sharesOutstanding: ['CommonStockSharesOutstanding', 'NumberOfSharesOutstanding', 'EntityCommonStockSharesOutstanding']
} as const;

export type AnnualField = keyof typeof annualConcepts;
export interface AnnualReport {
    fiscalEnd: string;
    periodStart: string | null;
    filedAt: string | null;
    accession: string | null;
    standard: string;
    currency: string;
    revenue: number | null;
    netIncome: number | null;
    eps: number | null;
    assets: number | null;
    liabilities: number | null;
    equity: number | null;
    sharesOutstanding: number | null;
    derivedAssets?: true;
}

export interface AnnualFiling { end: string; filed: string; accession: string; form?: string; primaryDocument?: string; }
const annualForms = new Set(['10-K', '10-K/A', '10-KT', '10-KT/A', '20-F', '20-F/A', '40-F', '40-F/A']);

export function annualFilings(recent: any, cutoff: string): AnnualFiling[] {
    const filings: AnnualFiling[] = [];
    for (let i = 0; i < (recent?.form?.length ?? 0); i++) {
        const end = recent.reportDate?.[i];
        const filed = recent.filingDate?.[i];
        const accession = recent.accessionNumber?.[i];
        if (annualForms.has(recent.form[i]) && validDate(end) && validDate(filed) && end <= cutoff && filed <= cutoff && typeof accession === 'string') {
            const primaryDocument = recent.primaryDocument?.[i];
            filings.push({ end, filed, accession, form: recent.form[i],
                ...(typeof primaryDocument === 'string' ? { primaryDocument } : {}) });
        }
    }
    return filings.sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
}

export function validDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Annual forms also contain quarterly and comparative facts. Match the actual
// report end and accession, then keep one reporting period and currency together.
export function selectAnnualReport(payload: any, filings: AnnualFiling[], cutoff: string): AnnualReport | null {
    for (const filing of filings) {
        let best: AnnualReport | null = null;
        let bestCount = 0;
        for (const standard of ['us-gaap', 'ifrs-full']) {
            const concepts = payload?.facts?.[standard];
            if (!concepts) continue;
            const periods = new Map<string, { start: string; currency: string; days: number }>();
            for (const field of ['revenue', 'netIncome', 'eps'] as const) {
                for (const concept of annualConcepts[field]) {
                    for (const [unit, facts] of Object.entries<any>(concepts[concept]?.units ?? {})) {
                        const currency = unit.replace('/shares', '');
                        if (!/^[A-Z]{3}$/.test(currency)) continue;
                        for (const fact of facts) {
                            if (fact.accn !== filing.accession || fact.end !== filing.end || fact.filed > cutoff || !annualForms.has(fact.form)
                                || !validDate(fact.start) || !Number.isFinite(fact.val)) continue;
                            const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000;
                            if (days > 0 && days <= 395) periods.set(currency + '/' + fact.start, { start: fact.start, currency, days });
                        }
                    }
                }
            }
            // Full-year facts win over Q4 disclosures; for a first short year,
            // the longest period ending at the filing's report date is the annual one.
            const candidates = [...periods.values()].sort((a, b) => b.days - a.days || Number(b.currency === 'USD') - Number(a.currency === 'USD'));
            const chosenCurrencies = new Set<string>();
            for (const period of candidates) {
                if (chosenCurrencies.has(period.currency)) continue;
                chosenCurrencies.add(period.currency);
                const report: AnnualReport = { fiscalEnd: filing.end, periodStart: period.start, filedAt: filing.filed,
                    accession: filing.accession, currency: period.currency, standard, revenue: null, netIncome: null, eps: null,
                    assets: null, liabilities: null, equity: null, sharesOutstanding: null };
                for (const field of Object.keys(annualConcepts) as AnnualField[]) {
                    const unit = field === 'eps' ? period.currency + '/shares' : field === 'sharesOutstanding' ? 'shares' : period.currency;
                    for (const concept of annualConcepts[field]) {
                        const facts = concepts[concept]?.units?.[unit] ?? (field === 'sharesOutstanding' ? payload.facts?.dei?.[concept]?.units?.shares : undefined) ?? [];
                        const fact = facts.find((value: any) => value.accn === filing.accession && value.end === filing.end
                            && value.filed <= cutoff && Number.isFinite(value.val)
                            && (['assets', 'liabilities', 'equity', 'sharesOutstanding'].includes(field) ? !value.start : value.start === period.start));
                        if (fact) { report[field] = fact.val; break; }
                    }
                }
                const count = [report.revenue, report.netIncome, report.eps].filter(value => value !== null).length;
                if (count > bestCount) { best = report; bestCount = count; }
            }
        }
        if (best) return best;
    }
    return null;
}
