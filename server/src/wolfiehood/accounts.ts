import { randomUUID } from 'node:crypto';
import type { CookieOptions, Request } from 'express';
import { Router } from 'express';
import { AVATAR_TYPES, MAX_AVATAR_BYTES, MIN_PASSWORD_LENGTH } from '@wolfie-lists/shared';
import type { Account } from '@wolfie-lists/shared/wolfiehood';
import { hashPassword, passwordMatches } from '../auth/passwords';
import { signToken, verifyToken, COOKIE_OPTIONS } from '../auth/tokens';
import { query, withTransaction } from '../db';
import { TOKEN_LIFETIME_SECONDS } from '../config';
import { HttpError } from '../middleware/errorHandlers';
import { InvalidFields, readBody } from './errors';

export const SESSION_COOKIE = 'wolfiehood_session';
const sessionOptions: CookieOptions = { ...COOKIE_OPTIONS, sameSite: 'strict' };
const loginError = 'Invalid email or password.';
const userColumns = 'id, email, username, avatar_url, share_portfolio, cash';

export interface AccountRow {
    id: number;
    email: string;
    username: string;
    avatar_url: string | null;
    share_portfolio: boolean;
    cash: string;
}

function privateAccount(row: AccountRow): Account {
    return {
        id: row.id, email: row.email, username: row.username, avatarUrl: row.avatar_url,
        sharePortfolio: row.share_portfolio, cash: Number(row.cash)
    };
}

async function session(req: Request) {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string') return null;
    const subject = verifyToken(token);
    if (!subject?.startsWith('wolfiehood:')) return null;
    const id = subject.slice('wolfiehood:'.length);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return null;
    const [row] = await query<{ user_id: number }>(
        'SELECT user_id FROM sessions WHERE id = $1 AND expires_at > now()', [id]
    );
    if (!row) return null;
    return { id, userId: row.user_id };
}

export async function optionalUser(req: Request): Promise<number | null> {
    return (await session(req))?.userId ?? null;
}

export async function requireUser(req: Request): Promise<number> {
    const id = await optionalUser(req);
    if (id === null) throw new HttpError(401, 'Log in to continue.');
    return id;
}

function emailValue(input: unknown, fields: Record<string, string>) {
    const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        fields.email = 'Enter a valid email address.';
    }
    return email;
}

function usernameValue(input: unknown, fields: Record<string, string>) {
    const username = typeof input === 'string' ? input.trim() : '';
    if (!username || username.length > 40) fields.username = 'Enter a username of 1 to 40 characters.';
    return username;
}

function passwordValue(input: unknown, confirmation: unknown, fields: Record<string, string>, key: string, confirmKey: string) {
    const password = typeof input === 'string' ? input : '';
    if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password) > 72) {
        fields[key] = 'Use at least 8 characters and at most 72 UTF-8 bytes.';
    }
    if (password !== confirmation) fields[confirmKey] = 'Passwords must match.';
    return password;
}

function avatarValue(input: unknown, fields: Record<string, string>) {
    if (input === undefined || input === null) return null;
    const match = typeof input === 'string' ? /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input) : null;
    if (match && AVATAR_TYPES.includes(match[1])) {
        const bytes = Buffer.from(match[2], 'base64');
        const type = match[1];
        const isPng = type === 'image/png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
        const isJpeg = type === 'image/jpeg' && bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
        const isWebp = type === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF'
            && bytes.toString('ascii', 8, 12) === 'WEBP';
        if (bytes.length < MAX_AVATAR_BYTES && (isPng || isJpeg || isWebp) && match[2] === bytes.toString('base64')) {
            return input as string;
        }
    }
    fields.avatarDataUrl = 'Choose a PNG, JPEG or WebP image smaller than 1 MB.';
    return null;
}

const router = Router();
router.post('/auth/register', async (req, res) => {
    const body = readBody(req.body);
    const fields: Record<string, string> = {};
    const email = emailValue(body.email, fields);
    const username = usernameValue(body.username, fields);
    const password = passwordValue(body.password, body.passwordConfirmation, fields, 'password', 'passwordConfirmation');
    const avatar = avatarValue(body.avatarDataUrl, fields);
    if (Object.keys(fields).length) throw new InvalidFields(fields);
    const passwordHash = await hashPassword(password);
    const [row] = await query<{ id: number; username: string; avatar_url: string | null }>(
        `INSERT INTO users (email, username, password_hash, avatar_url) VALUES ($1,$2,$3,$4)
         ON CONFLICT (email) DO NOTHING RETURNING id, username, avatar_url`,
        [email, username, passwordHash, avatar]
    );
    if (!row) throw new HttpError(409, 'Email address is already registered.');
    res.status(201).json({ id: row.id, username: row.username, avatarUrl: row.avatar_url });
});

let dummyHash: Promise<string> | undefined;

router.post('/auth/login', async (req, res) => {
    const body = readBody(req.body);
    const fields: Record<string, string> = {};
    const email = emailValue(body.email, fields);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) fields.password = 'Enter your password.';
    if (Object.keys(fields).length) throw new InvalidFields(fields);
    if (Buffer.byteLength(password) > 72) throw new HttpError(401, loginError);

    const [row] = await query<AccountRow & { password_hash: string }>(
        `SELECT ${userColumns}, password_hash FROM users WHERE email = $1`, [email]
    );
    dummyHash ??= hashPassword(randomUUID());
    const matches = await passwordMatches(password, row?.password_hash ?? await dummyHash);
    if (!row || !matches) throw new HttpError(401, loginError);

    const id = randomUUID();
    const expires = new Date(Date.now() + TOKEN_LIFETIME_SECONDS * 1000);
    await query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1,$2,$3)', [id, row.id, expires]);
    res.cookie(SESSION_COOKIE, signToken(`wolfiehood:${id}`), sessionOptions);
    res.json({ user: privateAccount(row) });
});

router.get('/auth/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const [row] = await query<AccountRow>(`SELECT ${userColumns} FROM users WHERE id = $1`, [await requireUser(req)]);
    if (!row) throw new HttpError(401, 'Log in to continue.');
    res.json(privateAccount(row));
});

router.post('/auth/logout', async (req, res) => {
    const current = await session(req);
    if (!current) throw new HttpError(401, 'Log in to continue.');
    await query('DELETE FROM sessions WHERE id = $1', [current.id]);
    const { httpOnly, sameSite, secure, path } = sessionOptions;
    res.clearCookie(SESSION_COOKIE, { httpOnly, sameSite, secure, path }).status(204).end();
});

router.patch('/account', async (req, res) => {
    const current = await session(req);
    if (!current) throw new HttpError(401, 'Log in to continue.');
    const body = readBody(req.body);
    const fields: Record<string, string> = {};
    if (body.email !== undefined) fields.email = 'Email cannot be changed.';
    if (body.sharePortfolio !== undefined && typeof body.sharePortfolio !== 'boolean') {
        fields.sharePortfolio = 'Choose whether to share your portfolio.';
    }
    const username = body.username === undefined ? null : usernameValue(body.username, fields);
    const avatar = avatarValue(body.avatarDataUrl, fields);
    let password: string | null = null;
    if (body.newPassword !== undefined || body.newPasswordConfirmation !== undefined || body.currentPassword !== undefined) {
        password = passwordValue(body.newPassword, body.newPasswordConfirmation, fields, 'newPassword', 'newPasswordConfirmation');
        if (typeof body.currentPassword !== 'string' || !body.currentPassword || Buffer.byteLength(body.currentPassword) > 72) {
            fields.currentPassword = 'Enter your current password.';
        }
    }
    if (Object.keys(fields).length) throw new InvalidFields(fields);

    const updated = await withTransaction(async (client) => {
        let newHash: string | null = null;
        if (password !== null) {
            const { rows: [row] } = await client.query<{ password_hash: string }>(
                'SELECT password_hash FROM users WHERE id = $1 FOR UPDATE', [current.userId]
            );
            if (!row || !(await passwordMatches(body.currentPassword as string, row.password_hash))) {
                throw new HttpError(401, 'Current password is incorrect.');
            }
            newHash = await hashPassword(password);
            await client.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [current.userId, current.id]);
        }
        const { rows: [row] } = await client.query<AccountRow>(
            `UPDATE users SET username = COALESCE($1, username),
                 avatar_url = CASE WHEN $2 THEN $3 ELSE avatar_url END,
                 share_portfolio = COALESCE($4, share_portfolio), password_hash = COALESCE($5, password_hash)
             WHERE id = $6 RETURNING ${userColumns}`,
            [username, body.avatarDataUrl !== undefined, avatar, body.sharePortfolio ?? null, newHash, current.userId]
        );
        if (!row) throw new HttpError(401, 'Log in to continue.');
        return row;
    });
    res.json(privateAccount(updated));
});

export default router;
