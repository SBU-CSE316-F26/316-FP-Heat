import cookieParser from 'cookie-parser';
import express from 'express';
import { query } from '../db';
import accounts from './accounts';
import investors from './investors';
import comments from './comments';
import listEdits from './listEdits';
import lists from './lists';
import portfolio from './portfolio';
import stockDetail from './stockDetail';
import market from './market';
import { sendError } from './errors';

export function createWolfiehoodApp() {
    const app = express();
    app.use(express.json({ limit: '1500kb' }));
    app.use(cookieParser());

    app.get('/api/health', async (_req, res) => {
        try {
            await query('SELECT 1');
            res.status(204).end();
        } catch {
            res.status(503).end();
        }
    });

    app.use('/api', accounts, market, stockDetail, portfolio, lists, listEdits, comments, investors);
    app.use('/api', (_req, res) => res.status(404).json({ error: 'Route not found.' }));
    app.use(sendError);
    return app;
}
