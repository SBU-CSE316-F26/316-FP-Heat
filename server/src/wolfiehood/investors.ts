import { Router } from 'express';
import type { InvestorProfile, InvestorRow, Page, TrendingResponse } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { optionalUser } from './accounts';
import { enumValue, pageValues, positiveId, searchValue } from './inputs';
import { listMetadata, listSummary, type ListRow } from './lists';
import { quote, type QuoteRow } from './market';
import { portfolioSummary, positionsFor } from './portfolio';

const scoreExplanation = 'Each investor contributes their latest published rating for a stock: Strong Buy +2, Buy +1, Hold 0, Sell −1, Strong Sell −2. Drafts are excluded.';

const sortColumns = { return: 'public_return', publishedLists: 'published_count', username: 'lower(username)' } as const;

interface InvestorDb {
    id: number;
    username: string;
    avatar_url: string | null;
    share_portfolio: boolean;
    public_return: string | null;
    leaderboard_rank: number | null;
    published_count: number;
}

function investor(row: InvestorDb): InvestorRow {
    return { id: row.id, username: row.username, avatarUrl: row.avatar_url, portfolioPrivate: !row.share_portfolio,
        totalReturn: row.public_return === null ? null : Number(row.public_return),
        rank: row.leaderboard_rank, publishedListCount: row.published_count };
}

const rankQuery = `WITH prices AS MATERIALIZED (
        SELECT id, latest_price FROM stock_quotes
        WHERE id IN (SELECT DISTINCT stock_id FROM positions)
    ), holdings AS (
        SELECT p.user_id, sum(p.shares * s.latest_price) AS value FROM positions p
        JOIN prices s ON s.id=p.stock_id GROUP BY p.user_id
    ), published AS (
        SELECT owner_id,count(*)::int AS published_count FROM lists WHERE published_at IS NOT NULL GROUP BY owner_id
    ), visibility AS (
        SELECT u.id,u.username,u.avatar_url,u.share_portfolio,coalesce(p.published_count,0) AS published_count,
               CASE WHEN u.share_portfolio THEN (u.cash + coalesce(h.value,0)) / 100000 - 1 END AS public_return
        FROM users u LEFT JOIN holdings h ON h.user_id=u.id LEFT JOIN published p ON p.owner_id=u.id
    ), ranked AS (
        SELECT *, CASE WHEN share_portfolio THEN row_number() OVER (
            PARTITION BY share_portfolio ORDER BY public_return DESC, id)::int END AS leaderboard_rank
        FROM visibility
    )`;

const router = Router();

router.get('/trending', async (_req, res) => {
    const trending = await withTransaction(async (client): Promise<TrendingResponse> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [date] } = await client.query<{ date: string }>(
            'SELECT COALESCE(max(trading_date), current_date)::text AS date FROM stock_prices'
        );
        const { rows } = await client.query<QuoteRow & { score: number; investors: number; bullish: number; bearish: number }>(
            `WITH ranked_stocks AS (
                SELECT stock_id, sum(CASE rating WHEN 'STRONG_BUY' THEN 2 WHEN 'BUY' THEN 1
                    WHEN 'SELL' THEN -1 WHEN 'STRONG_SELL' THEN -2 ELSE 0 END)::int AS score,
                    count(*)::int AS investors,
                    count(*) FILTER (WHERE rating IN ('BUY','STRONG_BUY'))::int AS bullish,
                    count(*) FILTER (WHERE rating IN ('SELL','STRONG_SELL'))::int AS bearish
                FROM published_opinions GROUP BY stock_id
            )
            SELECT s.*, r.score,r.investors,r.bullish,r.bearish
            FROM ranked_stocks r JOIN stock_quotes s ON s.id=r.stock_id
            ORDER BY r.score DESC,s.symbol ASC LIMIT 25`
        );
        return { asOfDate: date.date, scoringExplanation: scoreExplanation,
            items: rows.map((row, index) => ({
                rank: index + 1, stock: quote(row), score: row.score, investorCount: row.investors,
                bullishCount: row.bullish, bearishCount: row.bearish
            })) };
    });
    res.set('Cache-Control', 'no-store').json(trending);
});

router.get('/investors', async (req, res) => {
    const q = searchValue(req.query.q, 'q');
    const sort = enumValue(req.query.sort, ['return','publishedLists','username'] as const, 'sort', 'return');
    const order = enumValue(req.query.order, ['asc','desc'] as const, 'order', 'desc');
    const { page, pageSize, offset } = pageValues(req.query);
    const result = await withTransaction(async (client): Promise<Page<InvestorRow>> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [count] } = await client.query<{ total: number }>(
            'SELECT count(*)::int AS total FROM users WHERE strpos(lower(username),lower($1)) > 0 OR $1 = \'\'', [q]
        );
        const { rows } = await client.query<InvestorDb>(
            `${rankQuery} SELECT * FROM ranked WHERE $1='' OR strpos(lower(username),lower($1)) > 0
             ORDER BY ${sortColumns[sort]} ${order} NULLS LAST, id ASC LIMIT $2 OFFSET $3`, [q, pageSize, offset]
        );
        return { items: rows.map(investor), page, pageSize, total: count.total };
    });
    res.set('Cache-Control', 'no-store').json(result);
});

router.get('/investors/:userId', async (req, res) => {
    const id = positiveId(req.params.userId);
    const viewer = await optionalUser(req);
    const { page, pageSize, offset } = pageValues(req.query);
    const profile = await withTransaction(async (client): Promise<InvestorProfile> => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [row] } = await client.query<InvestorDb>(`${rankQuery} SELECT * FROM ranked WHERE id=$1`, [id]);
        if (!row) throw new HttpError(404, 'Investor not found.');
        const { rows: published } = await client.query<ListRow>(
            `SELECT ${listMetadata} FROM lists l JOIN users u ON u.id=l.owner_id
             WHERE l.owner_id=$1 AND l.published_at IS NOT NULL ORDER BY l.published_at DESC,l.id DESC LIMIT $2 OFFSET $3`,
            [id, pageSize, offset]
        );
        const permissions = row.share_portfolio || viewer === id;
        const member = investor(row);
        if (permissions && !row.share_portfolio) member.totalReturn = (await portfolioSummary(client, id)).totalReturn;
        return { ...member, positions: permissions ? await positionsFor(client, id) : undefined,
            publishedLists: published.map(listSummary), publishedPage: page, publishedPageSize: pageSize };
    });
    res.set('Cache-Control', 'no-store').json(profile);
});

export default router;
