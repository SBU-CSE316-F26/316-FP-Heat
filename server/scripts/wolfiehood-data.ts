import 'dotenv/config';
import { resolve } from 'node:path';
import { closeDatabase, connectDatabase } from '../src/db';
import { migrateWolfiehood } from '../src/wolfiehood/migrate';
import { generateSample } from '../src/wolfiehood/data/sampleData';
import { importFundamentals } from '../src/wolfiehood/data/importFundamentals';
import { importPrices, importUniverse } from '../src/wolfiehood/data/importMarket';

const [command, first, second, third] = process.argv.slice(2);
const database = process.env.WOLFIEHOOD_DATABASE_URL;
if (!database) throw new Error('Set WOLFIEHOOD_DATABASE_URL in server/.env.');
connectDatabase(database);
try {
    await migrateWolfiehood();
    if (command === 'universe') {
        const path = first ?? process.env.WOLFIEHOOD_INDEX_FILE;
        const cwd = process.env.INIT_CWD ?? process.cwd();
        console.log({ securities: await importUniverse(path ? resolve(cwd, path) : undefined, second ? resolve(cwd, second) : undefined, fetch, third ? resolve(cwd, third) : undefined) });
    } else if (command === 'prices') {
        const key = process.env.MASSIVE_API_KEY;
        if (!key) throw new Error('Set MASSIVE_API_KEY in server/.env.');
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
        const end = new Date(today + 'T00:00:00Z');
        end.setUTCDate(end.getUTCDate() - 1);
        const start = new Date(end);
        start.setUTCFullYear(start.getUTCFullYear() - 1);
        console.log(await importPrices({
            from: first ?? start.toISOString().slice(0, 10),
            through: second ?? end.toISOString().slice(0, 10), key
        }));
    } else if (command === 'fundamentals') {
        const cutoff = second ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(second) ? second + 'T23:59:59.999Z' : second) : undefined;
        const symbols = first?.toLowerCase() === 'all' ? undefined : first?.split(',').map(symbol => symbol.trim());
        console.log(await importFundamentals(process.env.SEC_USER_AGENT ?? '', symbols,
            fetch, undefined, { asOf: cutoff, filingsOnly: third === '--filings-only' }));
    } else if (command === 'sample' || command === 'reset') {
        const start = Date.now();
        if (command === 'reset' && process.env.NODE_ENV === 'production') throw new Error('Sample reset is for development.');
        const result = await generateSample({
            seed: first ?? process.env.WOLFIEHOOD_SEED ?? 'wolfiehood-2026',
            anchor: second ? new Date(second) : new Date(), reset: command === 'reset'
        });
        console.log({ ...result, seconds: (Date.now() - start) / 1000 });
    } else {
        throw new Error('Unknown market data command.');
    }
} finally {
    await closeDatabase();
}
