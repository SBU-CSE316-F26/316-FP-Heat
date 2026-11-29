import { Router } from 'express';
import type { PoolClient } from 'pg';
import { RATINGS, type ListItem, type ListItemInput, type Rating } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { requireUser } from './accounts';
import { InvalidFields, readBody } from './errors';
import { positiveId } from './inputs';
import { itemsSql, listItem, listText, lockOwnedList, readList, type ItemRow } from './lists';

function itemInput(value: unknown): ListItemInput {
    const item = readBody(value);
    if (typeof item.stockId !== 'number' || !Number.isInteger(item.stockId) || item.stockId < 1 || item.stockId > 2147483647) {
        throw new InvalidFields({ stockId: 'Choose an existing stock.' });
    }
    if (typeof item.rating !== 'string' || !RATINGS.includes(item.rating as Rating)) {
        throw new InvalidFields({ rating: 'Choose a supported rating.' });
    }
    const target = item.targetPrice;
    if (target != null && (typeof target !== 'number' || !Number.isFinite(target) || target < 0.00000001 || target >= 1e12)) {
        throw new InvalidFields({ targetPrice: 'Enter a positive price below one trillion.' });
    }
    if (typeof item.position !== 'number' || !Number.isInteger(item.position) || item.position < 0) {
        throw new InvalidFields({ position: 'Use a nonnegative whole-number position.' });
    }
    return { stockId: item.stockId, rating: item.rating as Rating, targetPrice: target as number | null | undefined,
        note: listText(item.note, 'note', 1000), position: item.position };
}

async function replaceItems(client: PoolClient, id: number, items: ListItemInput[]) {
    const stockIds = items.map(item => item.stockId);
    if (new Set(stockIds).size !== items.length) throw new InvalidFields({ items: 'A stock can only appear once in a list.' });
    const found = await client.query('SELECT id FROM stocks WHERE id=ANY($1::int[])', [stockIds]);
    if (found.rowCount !== items.length) throw new InvalidFields({ items: 'One or more stocks do not exist.' });
    await client.query('DELETE FROM list_items WHERE list_id=$1 AND NOT (stock_id=ANY($2::int[]))', [id, stockIds]);
    await client.query(`INSERT INTO list_items (list_id,stock_id,rating,target_price,note,position)
        SELECT $1,stock_id,rating,target_price,note,position
        FROM jsonb_to_recordset($2::jsonb) AS items(stock_id int,rating text,target_price numeric,note text,position int)
        ON CONFLICT (list_id,stock_id) DO UPDATE SET rating=excluded.rating,target_price=excluded.target_price,
            note=excluded.note,position=excluded.position`, [id, JSON.stringify(items.map((item, position) => ({
        stock_id: item.stockId, rating: item.rating, target_price: item.targetPrice, note: item.note, position
    })))]);
    await client.query('UPDATE lists SET saved_at=now() WHERE id=$1', [id]);
}

async function saveDraft(client: PoolClient, id: number, body: Record<string, unknown>) {
    if (!Array.isArray(body.items)) throw new InvalidFields({ items: 'Provide the recommended stocks.' });
    const items = body.items.map(itemInput).sort((a, b) => a.position - b.position);
    if (items.some((item, index) => item.position !== index)) {
        throw new InvalidFields({ items: 'List positions must be consecutive starting at zero.' });
    }
    if (body.description !== undefined) {
        await client.query('UPDATE lists SET description=$2 WHERE id=$1', [id, listText(body.description, 'description', 2000)]);
    }
    await replaceItems(client, id, items);
}

async function itemsOf(client: PoolClient, id: number): Promise<ListItem[]> {
    const { rows } = await client.query<ItemRow>(`${itemsSql} WHERE i.list_id=$1 ORDER BY i.position`, [id]);
    return rows.map(listItem);
}

const router = Router();

router.post('/lists', async (req, res) => {
    const user = await requireUser(req);
    const body = readBody(req.body ?? {});
    const description = listText(body.description, 'description', 2000);
    const draft = await withTransaction(async client => {
        const { rows: [row] } = await client.query<{ id: number }>(
            'INSERT INTO lists (owner_id,description) VALUES ($1,$2) RETURNING id', [user, description]
        );
        if (body.items !== undefined) await saveDraft(client, row.id, body);
        return readList(client, row.id, user);
    });
    res.status(201).json(draft);
});

router.patch('/lists/:listId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    const body = readBody(req.body);
    const saved = await withTransaction(async client => {
        await lockOwnedList(client, id, user, true);
        await saveDraft(client, id, body);
        return readList(client, id, user);
    });
    res.json(saved);
});

router.post('/lists/:listId/publish', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    const body = readBody(req.body ?? {});
    const published = await withTransaction(async client => {
        await lockOwnedList(client, id, user, true);
        if (Object.keys(body).length) await saveDraft(client, id, body);
        const result = await client.query(
            `UPDATE lists SET published_at=clock_timestamp(), saved_at=clock_timestamp()
             WHERE id=$1 AND EXISTS (SELECT 1 FROM list_items WHERE list_id=$1)`, [id]
        );
        if (!result.rowCount) throw new InvalidFields({ items: 'Add at least one stock before publishing.' });
        return readList(client, id, user);
    });
    res.json(published);
});

router.post('/lists/:listId/items', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    const item = itemInput(req.body);
    const added = await withTransaction(async client => {
        await lockOwnedList(client, id, user, true);
        const items: ListItemInput[] = await itemsOf(client, id);
        if (item.position > items.length) throw new InvalidFields({ position: 'The position is outside this list.' });
        items.splice(item.position, 0, item);
        await replaceItems(client, id, items);
        return (await itemsOf(client, id))[item.position];
    });
    res.status(201).json(added);
});

router.patch('/lists/:listId/items/:itemId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    const itemId = positiveId(req.params.itemId);
    const body = readBody(req.body);
    const saved = await withTransaction(async client => {
        await lockOwnedList(client, id, user, true);
        const original = await itemsOf(client, id);
        const existing = original.find(item => item.id === itemId);
        if (!existing) throw new HttpError(404, 'List item not found.');
        const item = itemInput({ ...existing, ...body, stockId: existing.stockId });
        if (item.position >= original.length) throw new InvalidFields({ position: 'The position is outside this list.' });
        const remaining: ListItemInput[] = original.filter(entry => entry.id !== itemId);
        remaining.splice(item.position, 0, item);
        await replaceItems(client, id, remaining);
        return (await itemsOf(client, id))[item.position];
    });
    res.json(saved);
});

router.delete('/lists/:listId/items/:itemId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.listId);
    const itemId = positiveId(req.params.itemId);
    await withTransaction(async client => {
        await lockOwnedList(client, id, user, true);
        const items = await itemsOf(client, id);
        const remaining = items.filter(item => item.id !== itemId);
        if (items.length === remaining.length) throw new HttpError(404, 'List item not found.');
        await replaceItems(client, id, remaining);
    });
    res.status(204).end();
});

export default router;
