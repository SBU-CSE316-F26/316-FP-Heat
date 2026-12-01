import { Router } from 'express';
import type { PoolClient } from 'pg';
import type { Comment, LikeResult } from '@wolfie-lists/shared/wolfiehood';
import { withTransaction } from '../db';
import { HttpError } from '../middleware/errorHandlers';
import { optionalUser, requireUser } from './accounts';
import { InvalidFields, readBody } from './errors';
import { enumValue, positiveId } from './inputs';

type Subject = 'stock_id' | 'list_id';

interface CommentRow {
    id: number;
    stock_id: number | null;
    list_id: number | null;
    parent_id: number | null;
    author_id: number;
    username: string;
    avatar_url: string | null;
    body: string;
    created_at: Date;
    edited_at: Date | null;
    likes: number;
    liked: boolean;
}

const commentFields = `c.*, u.username, u.avatar_url,
    (SELECT count(*)::int FROM comment_likes cl WHERE cl.comment_id=c.id) AS likes,
    EXISTS (SELECT 1 FROM comment_likes cl WHERE cl.comment_id=c.id AND cl.user_id=$2) AS liked`;

function comment(row: CommentRow): Comment {
    return {
        id: row.id, author: { id: row.author_id, username: row.username, avatarUrl: row.avatar_url },
        body: row.body, createdAt: row.created_at.toISOString(), edited: row.edited_at !== null,
        likeCount: row.likes, likedByCurrentUser: row.liked, replies: []
    };
}

function text(value: unknown) {
    const data = readBody(value);
    if (typeof data.body !== 'string' || !data.body.trim() || Array.from(data.body).length > 1000) {
        throw new InvalidFields({ body: 'Enter 1 to 1,000 characters.' });
    }
    return data.body.trim();
}

async function checkSubject(client: PoolClient, column: Subject, id: number, user: number | null, locked: boolean) {
    const lock = locked ? ' FOR KEY SHARE' : '';
    const result = column === 'stock_id'
        ? await client.query('SELECT id FROM stocks WHERE id=$1' + lock, [id])
        : await client.query('SELECT id FROM lists WHERE id=$1 AND (published_at IS NOT NULL OR owner_id=$2)' + lock, [id, user]);
    if (!result.rowCount) throw new HttpError(404, column === 'stock_id' ? 'Stock not found.' : 'List not found.');
}

async function commentFor(client: PoolClient, id: number, user: number, locked = true) {
    const { rows: [row] } = await client.query<CommentRow>(
        `SELECT ${commentFields} FROM comments c JOIN users u ON u.id=c.author_id
         LEFT JOIN lists l ON l.id=c.list_id WHERE c.id=$1
         AND (c.list_id IS NULL OR l.published_at IS NOT NULL OR l.owner_id=$2)
         ${locked ? 'FOR UPDATE OF c' : ''}`, [id, user]
    );
    if (!row) throw new HttpError(404, 'Comment not found.');
    return row;
}

async function savedComment(client: PoolClient, id: number, user: number) {
    return comment(await commentFor(client, id, user, false));
}

const router = Router();

for (const [path, column] of [['stocks', 'stock_id'], ['lists', 'list_id']] as const) {
    router.get(`/${path}/:subjectId/comments`, async (req, res) => {
        const id = positiveId(req.params.subjectId);
        const user = await optionalUser(req);
        const sort = enumValue(req.query.sort, ['newest','mostLiked'] as const, 'sort', 'newest');
        const items = await withTransaction(async client => {
            await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
            await checkSubject(client, column, id, user, false);
            const { rows } = await client.query<CommentRow>(
                `SELECT ${commentFields} FROM comments c JOIN users u ON u.id=c.author_id
                 WHERE c.${column}=$1 ORDER BY c.created_at ASC,c.id ASC`, [id, user]
            );
            const roots = new Map<number, Comment>();
            for (const row of rows) if (row.parent_id === null) roots.set(row.id, comment(row));
            for (const row of rows) if (row.parent_id !== null) roots.get(row.parent_id)?.replies.push(comment(row));
            return [...roots.values()].sort((a, b) =>
                (sort === 'mostLiked' ? b.likeCount - a.likeCount : 0) || b.createdAt.localeCompare(a.createdAt) || b.id - a.id
            );
        });
        res.set('Cache-Control', 'no-store').json({ items });
    });

    router.post(`/${path}/:subjectId/comments`, async (req, res) => {
        const user = await requireUser(req);
        const id = positiveId(req.params.subjectId);
        const body = text(req.body);
        const result = await withTransaction(async client => {
            await checkSubject(client, column, id, user, true);
            const { rows: [row] } = await client.query<{ id: number }>(
                `INSERT INTO comments (author_id,${column},body) VALUES ($1,$2,$3) RETURNING id`, [user, id, body]
            );
            return savedComment(client, row.id, user);
        });
        res.status(201).json(result);
    });
}

router.post('/comments/:commentId/replies', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.commentId);
    const body = text(req.body);
    const result = await withTransaction(async client => {
        const parent = await commentFor(client, id, user);
        if (parent.parent_id !== null) throw new HttpError(409, 'You can reply only to a top-level comment.');
        const { rows: [row] } = await client.query<{ id: number }>(
            `INSERT INTO comments (author_id,stock_id,list_id,parent_id,body)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`, [user, parent.stock_id, parent.list_id, id, body]
        );
        return savedComment(client, row.id, user);
    });
    res.status(201).json(result);
});

router.patch('/comments/:commentId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.commentId);
    const body = text(req.body);
    const saved = await withTransaction(async client => {
        const original = await commentFor(client, id, user);
        if (original.author_id !== user) throw new HttpError(403, 'You do not own this comment.');
        await client.query('UPDATE comments SET body=$1,edited_at=clock_timestamp() WHERE id=$2', [body, id]);
        return savedComment(client, id, user);
    });
    res.json(saved);
});

router.delete('/comments/:commentId', async (req, res) => {
    const user = await requireUser(req);
    const id = positiveId(req.params.commentId);
    await withTransaction(async client => {
        const original = await commentFor(client, id, user);
        if (original.author_id !== user) throw new HttpError(403, 'You do not own this comment.');
        await client.query('DELETE FROM comments WHERE id=$1', [id]);
    });
    res.status(204).end();
});

for (const [path, relation, key] of [
    ['lists', 'list_likes', 'list_id'],
    ['comments', 'comment_likes', 'comment_id']
] as const) {
    for (const method of ['put','delete'] as const) {
        router[method](`/${path}/:subjectId/like`, async (req, res) => {
            const user = await requireUser(req);
            const id = positiveId(req.params.subjectId);
            const like = method === 'put';
            const result = await withTransaction(async (client): Promise<LikeResult> => {
                if (path === 'lists') await checkSubject(client, 'list_id', id, user, true);
                else await commentFor(client, id, user);
                if (like) await client.query(`INSERT INTO ${relation} (${key},user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [id, user]);
                else await client.query(`DELETE FROM ${relation} WHERE ${key}=$1 AND user_id=$2`, [id, user]);
                const { rows: [row] } = await client.query<{ total: number }>(
                    `SELECT count(*)::int AS total FROM ${relation} WHERE ${key}=$1`, [id]
                );
                return { likeCount: row.total, likedByCurrentUser: like };
            });
            res.json(result);
        });
    }
}

export default router;
