import 'dotenv/config';
import { resolve } from 'node:path';
import { closeDatabase, connectDatabase } from '../src/db';
import { migrateWolfiehood } from '../src/wolfiehood/migrate';
import { importFundamentals } from '../src/wolfiehood/data/importFundamentals';
import { importPrices, importUniverse } from '../src/wolfiehood/data/importMarket';

const [command, first, second] = process.argv.slice(2);
const database = process.env.WOLFIEHOOD_DATABASE_URL;
if (!database) throw new Error('Set WOLFIEHOOD_DATABASE_URL in server/.env.');
connectDatabase(database);
try {
    await migrateWolfiehood();
    if (command === 'universe') {
        const path = first ?? process.env.WOLFIEHOOD_INDEX_FILE;
        if (!path) throw new Error('Pass the index constituent JSON path to data:universe.');
        const cwd = process.env.INIT_CWD ?? process.cwd();
        console.log({ securities: await importUniverse(resolve(cwd, path), second ? resolve(cwd, second) : undefined) });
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
        console.log(await importFundamentals(process.env.SEC_USER_AGENT ?? '', first));
    } else {
        throw new Error('Unknown market data command.');
    }
} finally {
    await closeDatabase();
}
