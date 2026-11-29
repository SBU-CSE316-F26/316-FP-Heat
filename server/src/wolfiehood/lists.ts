import { Router } from 'express';
import type { PoolClient } from 'pg';
import type { ListDetail, ListItem, ListSummary, Page, Rating } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { optionalUser, requireUser } from './accounts';
import { InvalidFields, readBody } from './errors';
import { enumValue, pageValues, positiveId, searchValue } from './inputs';

export interface ListRow {
    id: number;
    owner_id: number;
    description: string | null;
    published_at: Date | null;
    owner_name: string;
    owner_avatar: string | null;
    stock_preview: string[];
    stock_count: number;
    like_count: number;
    comment_count: number;
}

export interface ItemRow {
    id: number;
    stock_id: number;
    symbol: string;
    name: string;
    rating: Rating;
    target_price: string | null;
    note: string | null;
    position: number;
}

const publishedTitle = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'America/New_York'
});

export function listSummary(row: ListRow): ListSummary {
    return {
        id: row.id, title: row.published_at ? publishedTitle.format(row.published_at) : 'Draft',
        owner: { id: row.owner_id, username: row.owner_name, avatarUrl: row.owner_avatar },
        description: row.description, stockPreview: row.stock_preview, stockCount: row.stock_count,
        likeCount: row.like_count, commentCount: row.comment_count,
        publishedAt: row.published_at?.toISOString() ?? null
    };
}

export function listItem(row: ItemRow): ListItem {
    return { id: row.id, stockId: row.stock_id, symbol: row.symbol, name: row.name, rating: row.rating,
        targetPrice: row.target_price === null ? null : Number(row.target_price), note: row.note, position: row.position };
}

export const listMetadata = `l.*, u.username AS owner_name, u.avatar_url AS owner_avatar,
    (SELECT ARRAY(SELECT s.symbol FROM list_items i JOIN stocks s ON s.id=i.stock_id
        WHERE i.list_id=l.id ORDER BY i.position LIMIT 5)) AS stock_preview,
    (SELECT count(*)::int FROM list_items i WHERE i.list_id=l.id) AS stock_count,
    (SELECT count(*)::int FROM list_likes likes WHERE likes.list_id=l.id) AS like_count,
    0 AS comment_count`;

export const itemsSql = `SELECT i.*, s.symbol, s.name FROM list_items i JOIN stocks s ON s.id = i.stock_id`;

export async function readList(client: PoolClient, id: number, user: number | null): Promise<ListDetail> {
    const { rows: [row] } = await client.query<ListRow & { liked: boolean }>(
        `SELECT ${listMetadata},
           EXISTS (SELECT 1 FROM list_likes a WHERE a.list_id=l.id AND a.user_id=$2) AS liked
         FROM lists l JOIN users u ON u.id=l.owner_id
         WHERE l.id=$1 AND (l.published_at IS NOT NULL OR l.owner_id=$2)`, [id, user]
    );
    if (!row) throw new HttpError(404, 'List not found.');
    const { rows } = await client.query<ItemRow>(`${itemsSql} WHERE i.list_id=$1 ORDER BY i.position`, [id]);
    return { ...listSummary(row), items: rows.map(listItem), canEdit: row.owner_id === user && !row.published_at,
        isLikedByCurrentUser: row.liked };
}

export async function lockOwnedList(client: PoolClient, id: number, user: number, editable = false) {
    const { rows: [row] } = await client.query<{ owner_id: number; published_at: Date | null }>(
        'SELECT owner_id, published_at FROM lists WHERE id=$1 FOR UPDATE', [id]
    );
    if (!row || (!row.published_at && row.owner_id !== user)) throw new HttpError(404, 'List not found.');
    if (row.owner_id !== user) throw new HttpError(403, 'You do not own this list.');
    if (editable && row.published_at) throw new HttpError(409, 'Published lists cannot be edited.');
}

export function listText(value: unknown, field: string, limit: number) {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string' || value.length > limit) throw new InvalidFields({ [field]: `Use no more than ${limit} characters.` });
    return value.trim() || null;
}

const sorts = {
    date: 'COALESCE(published_at, saved_at)', likes: 'like_count', comments: 'comment_count',
    owner: 'lower(owner_name)', stockCount: 'stock_count', saved: 'saved_at'
} as const;

async function searchLists(reqQuery: Record<string, unknown>, user: number | null, stockId: number | null = null): Promise<Page<ListSummary>> {
    const owner = searchValue(reqQuery.owner, 'owner');
    const symbol = searchValue(reqQuery.symbol, 'symbol', 20).toUpperCase();
    const published = reqQuery.published === 'true' || stockId !== null;
    const drafts = reqQuery.drafts === 'true';
    const mine = user !== null && ((!owner && !symbol && !published) || drafts);
    const sort = enumValue(reqQuery.sort, ['date','likes','comments','owner','stockCount','saved'] as const, 'sort', drafts ? 'saved' : 'date');
    const order = enumValue(reqQuery.order, ['asc','desc'] as const, 'order', 'desc');
    const { page, pageSize, offset } = pageValues(reqQuery);

    const filters = `FROM lists l JOIN users u ON u.id=l.owner_id WHERE
        (l.published_at IS NOT NULL OR l.owner_id=$1)
        AND (NOT $2::boolean OR l.published_at IS NOT NULL)
        AND (NOT $3::boolean OR l.owner_id=$1)
        AND ($4 = '' OR strpos(lower(u.username), lower($4)) > 0)
        AND (($5 = '' AND $6::int IS NULL) OR EXISTS (
            SELECT 1 FROM list_items i JOIN stocks s ON s.id=i.stock_id WHERE i.list_id=l.id
            AND ($5 = '' OR s.symbol=$5) AND ($6::int IS NULL OR s.id=$6)))
        AND (NOT $7::boolean OR (l.owner_id=$1 AND l.published_at IS NULL))`;
    const values = [user, published, mine, owner, symbol, stockId, drafts];
    return withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        if (stockId !== null && !(await client.query('SELECT id FROM stocks WHERE id=$1', [stockId])).rowCount) {
            throw new HttpError(404, 'Stock not found.');
        }
        const { rows: [count] } = await client.query<{ total: number }>(`SELECT count(*)::int AS total ${filters}`, values);
        const { rows } = await client.query<ListRow>(
            `SELECT * FROM (SELECT ${listMetadata} ${filters}) AS visible
             ORDER BY ${sorts[sort]} ${order} NULLS LAST, id DESC LIMIT $8 OFFSET $9`, [...values, pageSize, offset]
        );
        return { items: rows.map(listSummary), page, pageSize, total: count.total };
    });
}

const router = Router();

router.get('/lists', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await searchLists(req.query, await optionalUser(req)));
});

router.get('/stocks/:stockId/lists', async (req, res) => {
    res.json(await searchLists(req.query, null, positiveId(req.params.stockId)));
});

router.get('/lists/:listId', async (req, res) => {
    const id = positiveId(req.params.listId);
    const user = await optionalUser(req);
    const result = await withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return readList(client, id, user);
    });
    res.set('Cache-Control', 'no-store').json(result);
});

router.post('/lists', async (req, res) => {
    const user = await requireUser(req);
    const description = listText(readBody(req.body ?? {}).description, 'description', 2000);
    const draft = await withTransaction(async client => {
        const { rows: [row] } = await client.query<{ id: number }>(
            'INSERT INTO lists (owner_id,description) VALUES ($1,$2) RETURNING id', [user, description]
        );
        return readList(client, row.id, user);
    });
    res.status(201).json(draft);
});

router.post('/lists/:listId/copy', async (req, res) => {
    const user = await requireUser(req);
    const source = positiveId(req.params.listId);
    const copy = await withTransaction(async client => {
        const { rows: [row] } = await client.query<{ id: number }>(
            `INSERT INTO lists (owner_id,description)
             SELECT $1,description FROM lists WHERE id=$2 AND (owner_id=$1 OR published_at IS NOT NULL) RETURNING id`, [user, source]
        );
        if (!row) throw new HttpError(404, 'List not found.');
        await client.query(`INSERT INTO list_items (list_id,stock_id,rating,target_price,note,position)
            SELECT $1,stock_id,rating,target_price,note,position FROM list_items WHERE list_id=$2`, [row.id, source]);
        return readList(client, row.id, user);
    });
    res.status(201).json(copy);
});

router.delete('/lists/:listId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    await withTransaction(async client => {
        await lockOwnedList(client, id, user);
        await client.query('DELETE FROM lists WHERE id=$1', [id]);
    });
    res.status(204).end();
});

export default router;
