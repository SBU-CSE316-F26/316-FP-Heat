/**
 * migrate.ts
 *
 * Brings the database's tables up to date by running every file in
 * migrations/ that has not been run on it yet, in file name order. The table
 * schema_migrations remembers which have, so running this again does nothing.
 *
 * This is how a schema changes over a project's life: never by editing the
 * tables by hand, always by adding a numbered file that everybody's database,
 * and the tests' throwaway ones, will run the same way.
 */
import { readdir, readFile } from 'node:fs/promises';
import { withTransaction } from './db';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

/** @returns the names of the files that were run just now */
export async function runMigrations(directory = MIGRATIONS): Promise<string[]> {
    const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
    return withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [7316001]);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
                              name text PRIMARY KEY,
                              run_at timestamptz NOT NULL DEFAULT now()
                           )`);
        const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
        const done = new Set(rows.map((row) => row.name));
        const ran: string[] = [];
        for (const name of files) {
            if (done.has(name)) continue;
            const sql = await readFile(new URL(name, directory), 'utf8');
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
            ran.push(name);
        }
        return ran;
    });
}
