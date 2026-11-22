import express from 'express';
import pg from 'pg';
import { connectDatabase, query } from '../src/db';
import { createWolfiehoodApp } from '../src/wolfiehood/app';
import { migrateWolfiehood } from '../src/wolfiehood/migrate';

const port = Number(process.env.WOLFIEHOOD_E2E_PORT);
const databasePort = Number(process.env.WOLFIEHOOD_E2E_DATABASE_PORT);
if (process.env.NODE_ENV !== 'test' || !port || !Number.isInteger(databasePort) || databasePort < 54000 || databasePort > 54999) {
    throw new Error('Playwright needs an explicit local test database port.');
}

const cluster = `postgres://postgres:postgres@127.0.0.1:${databasePort}`;
let initialized: Promise<void> | undefined;
async function initialize() {
    const admin = new pg.Client({ connectionString: cluster + '/postgres' });
    await admin.connect();
    try {
        await admin.query('CREATE DATABASE wolfiehood_test');
    } finally {
        await admin.end();
    }
    connectDatabase(cluster + '/wolfiehood_test');
    await migrateWolfiehood();
}

const server = express();
server.post('/test/reset', async (_req, res) => {
    initialized ??= initialize();
    await initialized;
    await query('TRUNCATE users RESTART IDENTITY CASCADE');
    res.sendStatus(204);
});
server.get('/test/ready', (_req, res) => res.sendStatus(204));
server.use(createWolfiehoodApp());
server.listen(port, '127.0.0.1');
