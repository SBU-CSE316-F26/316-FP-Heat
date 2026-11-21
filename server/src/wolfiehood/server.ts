import { PORT } from '../config';
import { closeDatabase, connectDatabase, query } from '../db';
import { createWolfiehoodApp } from './app';

const databaseUrl = process.env.WOLFIEHOOD_DATABASE_URL;
if (!databaseUrl) {
    throw new Error('Set WOLFIEHOOD_DATABASE_URL in server/.env.');
}

connectDatabase(databaseUrl);
try {
    await query('SELECT 1');
} catch {
    await closeDatabase();
    throw new Error('Could not connect to the PostgreSQL database in WOLFIEHOOD_DATABASE_URL.');
}

createWolfiehoodApp().listen(PORT, () => {
    console.log(`Wolfiehood API listening on http://localhost:${PORT}`);
});
