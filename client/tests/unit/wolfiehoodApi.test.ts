import { expect, it, vi } from 'vitest';
import { api, apiPath, ApiError, json } from '../../wolfiehood/src/api';

it('encodes queries without allowing a search term to add filters', () => {
    const path = apiPath('/stocks', { q: 'A&B = C', page: 2, exchange: '' });
    const url = new URL(path, 'http://localhost');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'A&B = C', page: '2' });
});

it('returns status and field errors and sends same-origin credentials', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Invalid.', fields: { email: 'Check email.' } }), { status: 400 }));
    vi.stubGlobal('fetch', fetch);
    await expect(api('/auth/register', json('POST', { email: 'bad' })))
        .rejects.toMatchObject({ status: 400, fields: { email: 'Check email.' } } satisfies Partial<ApiError>);
    expect(fetch).toHaveBeenCalledWith('/api/auth/register', expect.objectContaining({
        method: 'POST', credentials: 'same-origin'
    }));
});
