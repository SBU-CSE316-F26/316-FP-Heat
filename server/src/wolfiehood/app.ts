import cookieParser from 'cookie-parser';
import express from 'express';
import { query } from '../db';

export function createWolfiehoodApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());

    app.get('/api/health', async (_req, res) => {
        try {
            await query('SELECT 1');
            res.status(204).end();
        } catch {
            res.status(503).end();
        }
    });

    return app;
}
