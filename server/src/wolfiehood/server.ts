import { PORT } from '../config';
import { closeDatabase, connectDatabase, query } from '../db';
import { createWolfiehoodApp } from './app';
import { migrateWolfiehood } from './migrate';

const databaseUrl = process.env.WOLFIEHOOD_DATABASE_URL;
if (!databaseUrl) {
    throw new Error('Set WOLFIEHOOD_DATABASE_URL in server/.env.');
}
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 ||
    process.env.JWT_SECRET === 'replace-me-with-a-long-random-string') {
    throw new Error('Set JWT_SECRET to a random value of at least 32 characters in server/.env.');
}

connectDatabase(databaseUrl);
try {
    await query('SELECT 1');
    await migrateWolfiehood();
} catch (error) {
    await closeDatabase();
    throw new Error('Could not initialize the PostgreSQL database in WOLFIEHOOD_DATABASE_URL.', { cause: error });
}

createWolfiehoodApp().listen(PORT, () => {
    console.log(`Wolfiehood API listening on http://localhost:${PORT}`);
});
