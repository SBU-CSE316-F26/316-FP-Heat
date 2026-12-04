export const sp500Url = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv';

// Dow 30 membership snapshot. Update this list when the index announces a change.
export const dow30 = [
    ['MMM','3M'], ['AXP','American Express'], ['AMGN','Amgen'], ['AMZN','Amazon'],
    ['AAPL','Apple'], ['BA','Boeing'], ['CAT','Caterpillar'], ['CVX','Chevron'],
    ['CSCO','Cisco'], ['KO','Coca-Cola'], ['DIS','Walt Disney'], ['GS','Goldman Sachs'],
    ['HD','Home Depot'], ['HON','Honeywell'], ['IBM','IBM'], ['JNJ','Johnson & Johnson'],
    ['JPM','JPMorgan Chase'], ['MCD',"McDonald's"], ['MRK','Merck'], ['MSFT','Microsoft'],
    ['NKE','Nike'], ['NVDA','Nvidia'], ['PG','Procter & Gamble'], ['CRM','Salesforce'],
    ['SHW','Sherwin-Williams'], ['TRV','Travelers'], ['UNH','UnitedHealth Group'],
    ['VZ','Verizon'], ['V','Visa'], ['WMT','Walmart']
].map(([symbol, name]) => ({ symbol, name }));

export function parseSp500(csv: string) {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < csv.length; i++) {
        const char = csv[i];
        if (char === '"') {
            if (quoted && csv[i + 1] === '"') { cell += '"'; i++; }
            else quoted = !quoted;
        } else if (!quoted && (char === ',' || char === '\n')) {
            row.push(cell.replace(/\r$/, ''));
            cell = '';
            if (char === '\n') { rows.push(row); row = []; }
        } else cell += char;
    }
    if (quoted) throw new Error('Unclosed quoted field in S&P 500 data.');
    if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    const heading = rows.shift()?.map(value => value.replace(/^\uFEFF/, '').trim()) ?? [];
    const symbol = heading.indexOf('Symbol');
    const name = heading.indexOf(heading.includes('Name') ? 'Name' : 'Security');
    const sector = heading.indexOf(heading.includes('Sector') ? 'Sector' : 'GICS Sector');
    if ([symbol, name, sector].some(index => index < 0)) throw new Error('Unexpected S&P 500 table header.');
    const members = rows.filter(row => row.some(Boolean)).map(row => {
        if (!row[symbol]?.trim() || !row[name]?.trim() || !row[sector]?.trim()) throw new Error('Invalid S&P 500 constituent row.');
        return { symbol: row[symbol].trim(), name: row[name].trim(), sector: row[sector].trim() };
    });
    if (members.length < 500 || new Set(members.map(row => row.symbol)).size !== members.length) {
        throw new Error('The downloaded S&P 500 table is incomplete or contains duplicate symbols.');
    }
    return members;
}
