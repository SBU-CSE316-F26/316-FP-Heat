import { Router } from 'express';
import type { PoolClient } from 'pg';
import type { Page, Portfolio, PortfolioSummary, Position, Trade, TradeResult, TradeSide } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { requireUser } from './accounts';
import { InvalidFields, readBody } from './errors';
import { pageValues, positiveId } from './inputs';
import { quote, type QuoteRow } from './market';

const startingCash = 100000;

export async function portfolioSummary(client: PoolClient, userId: number): Promise<PortfolioSummary> {
    const { rows: [values] } = await client.query<{ cash: string; value: string; date: string | null }>(
        `SELECT u.cash,
                COALESCE((SELECT sum(p.shares * s.latest_price) FROM positions p
                   JOIN stock_quotes s ON s.id = p.stock_id WHERE p.user_id = u.id), 0) AS value,
                (SELECT max(trading_date)::text FROM stock_prices) AS date
         FROM users u WHERE u.id = $1`, [userId]
    );
    if (!values) throw new HttpError(404, 'Portfolio not found.');
    const cash = Number(values.cash);
    const holdingsValue = Number(values.value);
    const equity = cash + holdingsValue;
    return { cash, holdingsValue, equity, totalReturn: equity / startingCash - 1, asOfDate: values.date ?? undefined };
}

export async function positionsFor(client: PoolClient, userId: number): Promise<Position[]> {
    const { rows } = await client.query<QuoteRow & {
        shares: number; average_cost: string; value: string | null; gain: string | null;
    }>(`SELECT s.*, p.shares, p.average_cost, p.shares * s.latest_price AS value,
              p.shares * (s.latest_price - p.average_cost) AS gain
        FROM positions p JOIN stock_quotes s ON s.id = p.stock_id WHERE p.user_id = $1 ORDER BY s.symbol`, [userId]);
    return rows.map(row => ({
        stock: quote(row), shares: row.shares, averageCost: Number(row.average_cost),
        marketValue: Number(row.value), gain: Number(row.gain)
    }));
}

interface TradeRow {
    id: number;
    symbol: string;
    side: TradeSide;
    shares: number;
    fill_price: string;
    total: string;
    executed_at: Date;
}

function trade(row: TradeRow): Trade {
    return { id: row.id, symbol: row.symbol, side: row.side, shares: row.shares,
        fillPrice: Number(row.fill_price), total: Number(row.total), executedAt: row.executed_at.toISOString() };
}

async function tradesFor(client: PoolClient, userId: number, pagination: ReturnType<typeof pageValues>): Promise<Page<Trade>> {
    const { page, pageSize, offset } = pagination;
    const { rows: [count] } = await client.query<{ total: number }>('SELECT count(*)::int AS total FROM trades WHERE user_id = $1', [userId]);
    const { rows } = await client.query<TradeRow>(
        `SELECT t.*, s.symbol, t.fill_price * t.shares AS total FROM trades t JOIN stocks s ON s.id = t.stock_id
         WHERE t.user_id = $1 ORDER BY t.executed_at DESC, t.id DESC LIMIT $2 OFFSET $3`, [userId, pageSize, offset]
    );
    return { items: rows.map(trade), page, pageSize, total: count.total };
}

async function lockAccount(client: PoolClient, user: number) {
    const result = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user]);
    if (!result.rowCount) throw new HttpError(401, 'Log in to continue.');
}

const router = Router();

router.get('/portfolio', async (req, res) => {
    const user = await requireUser(req);
    const portfolio = await withTransaction(async (client): Promise<Portfolio> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const summary = await portfolioSummary(client, user);
        const positions = await positionsFor(client, user);
        const history = await tradesFor(client, user, pageValues({}));
        return { ...summary, positions, trades: history.items, tradePage: history.page,
            tradePageSize: history.pageSize, tradeTotal: history.total };
    });
    res.set('Cache-Control', 'no-store').json(portfolio);
});

router.get('/portfolio/trades', async (req, res) => {
    const user = await requireUser(req);
    const pagination = pageValues(req.query);
    const trades = await withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return tradesFor(client, user, pagination);
    });
    res.set('Cache-Control', 'no-store').json(trades);
});

router.post('/trades', async (req, res) => {
    const user = await requireUser(req);
    const body = readBody(req.body);
    const { side, shares } = body;
    if (side !== 'BUY' && side !== 'SELL') throw new InvalidFields({ side: 'Choose Buy or Sell.' });
    if (typeof shares !== 'number' || !Number.isInteger(shares) || shares < 1 || shares > 2147483647) {
        throw new InvalidFields({ shares: 'Enter a positive whole number of shares.' });
    }
    const stockId = positiveId(body.stockId);
    const result = await withTransaction(async (client): Promise<TradeResult> => {
        await lockAccount(client, user);
        const { rows: [current] } = await client.query<{
            latest_price: string | null; trading_date: string | null; symbol: string; active: boolean;
        }>('SELECT latest_price, trading_date, symbol, active FROM stock_quotes WHERE id = $1', [stockId]);
        if (!current) throw new HttpError(404, 'Stock not found.');
        if (!current.latest_price) throw new HttpError(409, 'There is no imported close for this stock.');
        if (side === 'BUY' && !current.active) throw new HttpError(409, 'This stock is no longer in the active universe.');

        if (side === 'BUY') {
            const balance = await client.query(
                'UPDATE users SET cash = cash - $2::numeric * $3 WHERE id = $1 AND cash >= $2::numeric * $3',
                [user, current.latest_price, shares]
            );
            if (!balance.rowCount) throw new HttpError(409, 'Insufficient cash for this order.');
            await client.query(`INSERT INTO positions (user_id, stock_id, shares, average_cost) VALUES ($1,$2,$3,$4)
                ON CONFLICT (user_id, stock_id) DO UPDATE SET
                    shares = positions.shares + excluded.shares,
                    average_cost = (positions.shares * positions.average_cost + excluded.shares * excluded.average_cost)
                                  / (positions.shares + excluded.shares)`,
                [user, stockId, shares, current.latest_price]);
        } else {
            const { rows: [owned] } = await client.query<{ shares: number }>(
                'SELECT shares FROM positions WHERE user_id = $1 AND stock_id = $2', [user, stockId]
            );
            if (!owned || owned.shares < shares) throw new HttpError(409, 'You do not own enough shares for this order.');
            if (owned.shares === shares) {
                await client.query('DELETE FROM positions WHERE user_id = $1 AND stock_id = $2', [user, stockId]);
            } else {
                await client.query('UPDATE positions SET shares = shares - $3 WHERE user_id = $1 AND stock_id = $2',
                    [user, stockId, shares]);
            }
            await client.query('UPDATE users SET cash = cash + $2::numeric * $3 WHERE id = $1', [user, current.latest_price, shares]);
        }

        const { rows: [fill] } = await client.query<TradeRow>(
            `INSERT INTO trades (user_id, stock_id, side, shares, fill_price, close_date)
             VALUES ($1,$2,$3,$4,$5,$6)
             RETURNING id, side, shares, fill_price, shares * fill_price AS total, executed_at`,
            [user, stockId, side, shares, current.latest_price, current.trading_date]
        );
        return { trade: trade({ ...fill, symbol: current.symbol }), portfolio: await portfolioSummary(client, user) };
    });
    res.status(201).json(result);
});

router.post('/portfolio/reset', async (req, res) => {
    const user = await requireUser(req);
    const summary = await withTransaction(async client => {
        await lockAccount(client, user);
        await client.query('DELETE FROM positions WHERE user_id = $1', [user]);
        await client.query('DELETE FROM trades WHERE user_id = $1', [user]);
        await client.query('UPDATE users SET cash = $2 WHERE id = $1', [user, startingCash]);
        return portfolioSummary(client, user);
    });
    res.json(summary);
});

export default router;
