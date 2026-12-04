import type { PoolClient } from 'pg';
import { RATINGS, type Rating, type TradeSide } from '@wolfie-lists/shared/wolfiehood';
import { hashPassword } from '../../auth/passwords';
import { withTransaction } from '../../db';

export const sampleSize = { users: 500, lists: 2000, comments: 20000, trades: 50000, likes: 10000 };
const initialCash = 100000_00000000n;
const dayMs = 86400000;
const samplePassword = 'wolfiehood-demo-123';

interface CloseRow {
    stock_id: number;
    trading_date: string;
    close: string;
}

interface UserRow {
    id: number;
    email: string;
    username: string;
    share_portfolio: boolean;
    password_hash: string;
    cash: string;
    created_at: string;
}

interface LedgerTrade {
    user_id: number;
    stock_id: number;
    side: TradeSide;
    shares: number;
    fill_price: string;
    close_date: string;
    executed_at: string;
}

interface PositionRow {
    user_id: number;
    stock_id: number;
    shares: number;
    average_cost: string;
}

interface ListSeed {
    id: number;
    owner_id: number;
    published_at: string | null;
    created_at: string;
    description: string;
}

interface ItemSeed {
    list_id: number;
    stock_id: number;
    rating: Rating;
    target_price: string | null;
    position: number;
}

interface CommentSeed {
    id: number;
    author_id: number;
    stock_id: number | null;
    list_id: number | null;
    parent_id: number | null;
    created_at: string;
    body: string;
}

function randomFrom(seed: string) {
    let state = 2166136261;
    for (const letter of seed) state = Math.imul(state ^ letter.codePointAt(0)!, 16777619);
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function priceUnits(text: string) {
    const [whole, digits = ''] = text.split('.');
    return BigInt(whole + digits.padEnd(8, '0'));
}

function decimal(value: bigint, scale: number) {
    const raw = value.toString().padStart(scale + 1, '0');
    return raw.slice(0, -scale) + '.' + raw.slice(-scale);
}

const iso = (value: number) => new Date(value).toISOString();

function pick<T>(items: readonly T[], random: () => number): T {
    return items[Math.floor(random() * items.length)];
}

function weighted<T>(items: readonly T[], random: () => number): T {
    return items[Math.floor(random() ** 2 * items.length)];
}

async function marketCalendar(client: PoolClient, anchor: Date) {
    const { rows } = await client.query<CloseRow>(
        `WITH available AS (
            SELECT max(trading_date) AS last_day FROM stock_prices
            WHERE trading_date + time '22:00' <= $1::timestamptz AT TIME ZONE 'UTC'
         ), universe AS (
            SELECT s.id FROM stocks s, available a WHERE s.active AND EXISTS (
                SELECT 1 FROM stock_prices p WHERE p.stock_id=s.id
                AND p.trading_date >= a.last_day - 365 AND p.trading_date <= a.last_day AND p.close <= 100000
            ) ORDER BY s.is_sp500 DESC, s.is_dow30 DESC, s.symbol LIMIT 128
         )
         SELECT p.stock_id,p.trading_date::text,p.close::text FROM stock_prices p
         JOIN universe u ON u.id=p.stock_id CROSS JOIN available a
         WHERE p.trading_date BETWEEN a.last_day - 365 AND a.last_day AND p.close <= 100000
         ORDER BY p.trading_date,p.stock_id`, [anchor.toISOString()]
    );
    if (!rows.length) throw new Error('Import market prices before generating sample data.');
    const closes = new Map<string, CloseRow[]>();
    const counts = new Map<number, number>();
    for (const row of rows) {
        const day = closes.get(row.trading_date) ?? [];
        day.push(row);
        closes.set(row.trading_date, day);
        counts.set(row.stock_id, (counts.get(row.stock_id) ?? 0) + 1);
    }
    const anchorStock = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a - b)[0];
    const days = [...closes.values()].filter(rows => rows.some(row => row.stock_id === anchorStock));
    const frequencies = new Map<number, number>();
    for (const day of days) for (const row of day) frequencies.set(row.stock_id, (frequencies.get(row.stock_id) ?? 0) + 1);
    return days.map(day => day.filter(row => frequencies.get(row.stock_id) === days.length));
}

async function userRows(anchor: number, random: () => number): Promise<UserRow[]> {
    const users: UserRow[] = [];
    for (let id = 1; id <= sampleSize.users; id++) {
        const member = id === 1 ? ['Joe', 'joe@shmo.com']
            : id === 2 ? ['Jane', 'jane@doe.com']
            : [`Sample Investor ${id}`, `sample-investor-${id}@example.test`];
        users.push({ id, username: member[0], email: member[1], password_hash: '',
            share_portfolio: id < 3 || random() >= 0.14,
            cash: decimal(initialCash, 8), created_at: iso(anchor - (370 + id) * dayMs) });
    }
    for (let offset = 0; offset < users.length; offset += 8) {
        await Promise.all(users.slice(offset, offset + 8).map(async user => {
            user.password_hash = await hashPassword(user.id === 1 ? '12345678' : user.id === 2 ? 'abcdefgh' : samplePassword);
        }));
    }
    return users;
}

function simulate(users: UserRow[], calendar: CloseRow[][], random: () => number, anchor: number) {
    const trades: LedgerTrade[] = [];
    const positions: PositionRow[] = [];
    const ordersPerUser = sampleSize.trades / sampleSize.users;
    for (const user of users) {
        let cash = initialCash;
        const holdings = new Map<number, { shares: number; average: bigint }>();
        for (let index = 0; index < ordersPerUser; index++) {
            const day = calendar[Math.floor(index * (calendar.length - 1) / (ordersPerUser - 1))];
            const owned = day.filter(bar => holdings.has(bar.stock_id));
            const affordable = day.filter(bar => priceUnits(bar.close) <= cash);
            const preferBuy = index === ordersPerUser - 1 || random() < 0.58;
            const sell = owned.length > 0 && (!preferBuy || affordable.length === 0);
            const bar = weighted(sell ? owned : affordable, random);
            if (!bar) throw new Error('The imported closes cannot support a complete simulated ledger.');
            const price = priceUnits(bar.close);
            const current = holdings.get(bar.stock_id) ?? { shares: 0, average: 0n };
            const cap = sell ? current.shares : Math.min(25, Number(cash / price));
            const shares = 1 + Math.floor(random() * Math.min(cap, 25));
            if (sell) {
                cash += BigInt(shares) * price;
                current.shares -= shares;
                if (current.shares === 0) holdings.delete(bar.stock_id);
            } else {
                cash -= BigInt(shares) * price;
                const size = current.shares + shares;
                const divisor = BigInt(size);
                const average = (current.average * BigInt(current.shares) + (price * 10000n) * BigInt(shares) + divisor / 2n) / divisor;
                holdings.set(bar.stock_id, { shares: size, average });
            }
            const closeTime = Date.parse(bar.trading_date + 'T22:00:00Z');
            trades.push({ user_id: user.id, stock_id: bar.stock_id, side: sell ? 'SELL' : 'BUY',
                shares, fill_price: bar.close, close_date: bar.trading_date,
                executed_at: iso(Math.min(anchor, closeTime + index * 1000)) });
        }
        user.cash = decimal(cash, 8);
        for (const [stock_id, position] of holdings) {
            positions.push({ user_id: user.id, stock_id, shares: position.shares, average_cost: decimal(position.average, 12) });
        }
    }
    return { trades, positions };
}

function recommendations(anchor: number, stocks: CloseRow[], owners: UserRow[], random: () => number) {
    const lists: ListSeed[] = [];
    const items: ItemSeed[] = [];
    for (let id = 1; id <= sampleSize.lists; id++) {
        const at = iso(anchor - id * 3900000);
        const owner = id <= owners.length ? owners[id - 1] : weighted(owners, random);
        const list = { id, owner_id: owner.id, published_at: id <= 2 || id % 7 !== 0 ? at : null,
            created_at: at, description: `Sample investment research ${id}` };
        lists.push(list);
        const chosen = new Map<number, CloseRow>();
        const size = Math.min(stocks.length, 1 + Math.floor(random() * 4));
        while (chosen.size < size) {
            const bar = weighted(stocks, random);
            chosen.set(bar.stock_id, bar);
        }
        [...chosen.values()].forEach((bar, position) => items.push({
            list_id: id, stock_id: bar.stock_id, position,
            rating: pick(RATINGS, random), target_price: random() < 0.7 ? bar.close : null
        }));
    }
    return { lists, items };
}

function activity(anchor: number, stocks: CloseRow[], lists: ListSeed[], users: UserRow[], random: () => number) {
    const available = lists.filter(list => list.published_at);
    const comments: CommentSeed[] = [];
    const roots = 16500;
    for (let id = 1; id <= sampleSize.comments; id++) {
        const root = id > roots ? comments[Math.floor(random() ** 2 * roots)] : undefined;
        const list = !root && random() < 0.68 ? weighted(available, random) : undefined;
        const earliest = root ? Date.parse(root.created_at) : list ? Date.parse(list.published_at!) : anchor - 75 * dayMs;
        const at = earliest + Math.floor(random() * (anchor - earliest));
        comments.push({
            id, author_id: pick(users, random).id, stock_id: root ? root.stock_id : list ? null : weighted(stocks, random).stock_id,
            list_id: root ? root.list_id : list?.id ?? null, parent_id: root?.id ?? null, created_at: iso(at),
            body: root ? `Sample reply ${id} about this recommendation.` : `Sample discussion ${id} about the closing data.`
        });
    }
    function likes<T extends { id: number }>(count: number, targets: T[]) {
        const used = new Map<string, { target_id: number; user_id: number }>();
        while (used.size < count) {
            const target_id = weighted(targets, random).id;
            const user_id = pick(users, random).id;
            used.set(`${target_id}/${user_id}`, { target_id, user_id });
        }
        return [...used.values()];
    }
    return { comments, listLikes: likes(4000, available), commentLikes: likes(sampleSize.likes - 4000, comments) };
}

async function bulk(client: PoolClient, sql: string, rows: readonly object[]) {
    for (let index = 0; index < rows.length; index += 2000) {
        await client.query(sql, [JSON.stringify(rows.slice(index, index + 2000))]);
    }
}

async function fullSample(calendar: CloseRow[][], random: () => number, anchor: number) {
    const users = await userRows(anchor, random);
    const ledger = simulate(users, calendar, random, anchor);
    const { lists, items } = recommendations(anchor, calendar.at(-1)!, users, random);
    return { users, ledger, lists, items, ...activity(anchor, calendar.at(-1)!, lists, users, random) };
}

// A small profile exercises the same reset and persistence path in every browser test.
// Production data commands always use the default full profile.
async function browserSample(client: PoolClient, anchor: number) {
    const { rows: [apple] } = await client.query<{ id: number }>("SELECT id FROM stocks WHERE symbol=$1", ['AAPL']);
    if (!apple) throw new Error('The browser profile requires the isolated AAPL market fixture.');
    const at = iso(anchor - 6 * dayMs + 14 * 3600000);
    const users: UserRow[] = [{ id: 1, email: 'analyst@example.test', username: 'Market Analyst',
        password_hash: await hashPassword('market-analyst-456'), share_portfolio: true,
        cash: decimal(initialCash, 8), created_at: iso(anchor - 30 * dayMs) }];
    const lists: ListSeed[] = [
        { id: 1, owner_id: 1, description: 'Public technology picks', published_at: at, created_at: at },
        { id: 2, owner_id: 1, description: 'Private investment notes', published_at: null, created_at: at }
    ];
    const items: ItemSeed[] = [{ list_id: 1, stock_id: apple.id, rating: 'BUY', target_price: '120', position: 0 }];
    return { users, lists, items, ledger: { trades: [] as LedgerTrade[], positions: [] as PositionRow[] },
        comments: [] as CommentSeed[], listLikes: [], commentLikes: [] };
}

export async function generateSample(options: { seed: string; anchor: Date; reset?: boolean; profile?: 'full' | 'browser' }) {
    const { seed, anchor, reset, profile = 'full' } = options;
    if (profile === 'browser' && process.env.NODE_ENV !== 'test') {
        throw new Error('The browser sample profile is restricted to test environments.');
    }
    if (!seed || !Number.isFinite(anchor.getTime())) throw new Error('Provide a seed and a valid anchor timestamp.');
    return withTransaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await client.query('SELECT pg_advisory_xact_lock($1)', [7316004]);
        await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        if (!reset && (await client.query('SELECT 1 FROM users LIMIT 1')).rowCount) {
            throw new Error('Sample generation requires an empty users table. Use data:reset to replace existing user data.');
        }
        const calendar = await marketCalendar(client, anchor);
        const random = randomFrom(seed);
        const time = anchor.getTime();
        const data = profile === 'browser' ? await browserSample(client, time) : await fullSample(calendar, random, time);
        const { users, ledger, lists, items, comments, listLikes, commentLikes } = data;
        if (reset) await client.query('TRUNCATE users RESTART IDENTITY CASCADE');

        await bulk(client, `INSERT INTO users (id,email,username,password_hash,share_portfolio,cash,created_at)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS u(id int,email text,username text,password_hash text,
                share_portfolio bool,cash numeric,created_at timestamptz)`, users);
        await bulk(client, `INSERT INTO lists (id,owner_id,published_at,created_at,description,saved_at)
            SELECT l.*, created_at FROM jsonb_to_recordset($1::jsonb)
                AS l(id int,owner_id int,published_at timestamptz,created_at timestamptz,description text)`, lists);
        await bulk(client, `INSERT INTO list_items (list_id,stock_id,rating,target_price,position)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS i(list_id int,stock_id int,rating text,target_price numeric,position int)`, items);
        await bulk(client, `INSERT INTO trades (user_id,stock_id,side,shares,fill_price,close_date,executed_at)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS t(user_id int,stock_id int,side text,shares int,
                fill_price numeric,close_date date,executed_at timestamptz)`, ledger.trades);
        await bulk(client, `INSERT INTO positions (user_id,stock_id,shares,average_cost)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(user_id int,stock_id int,shares int,average_cost numeric)`, ledger.positions);
        await bulk(client, `INSERT INTO comments (id,author_id,stock_id,list_id,parent_id,created_at,body)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS c(id int,author_id int,stock_id int,list_id int,parent_id int,created_at timestamptz,body text)`, comments);
        await bulk(client, `INSERT INTO list_likes (list_id,user_id)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS l(target_id int,user_id int)`, listLikes);
        await bulk(client, `INSERT INTO comment_likes (comment_id,user_id)
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS l(target_id int,user_id int)`, commentLikes);
        for (const [table, last] of [['users', users.length], ['lists', lists.length], ['comments', comments.length]] as const) {
            await client.query("SELECT setval(pg_get_serial_sequence($1,'id'),$2,$3)", [table, Math.max(last, 1), last > 0]);
        }
        return { seed, anchor: anchor.toISOString(), marketFrom: calendar[0][0].trading_date,
            marketThrough: calendar.at(-1)![0].trading_date, users: users.length, lists: lists.length,
            comments: comments.length, trades: ledger.trades.length, likes: listLikes.length + commentLikes.length };
    });
}
