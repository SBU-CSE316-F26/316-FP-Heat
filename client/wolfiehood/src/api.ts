export type { Account } from '@wolfie-lists/shared/wolfiehood';

export class ApiError extends Error {
    constructor(public status: number, message: string, public fields: Record<string, string> = {}) {
        super(message);
    }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch('/api' + path, {
        ...options,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...options.headers }
    });
    if (response.status === 204) return undefined as T;
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new ApiError(response.status, body.error ?? 'Could not complete the request.', body.fields);
    }
    return response.json() as Promise<T>;
}

export function json(method: string, data: unknown): RequestInit {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}

export function apiPath(path: string, filters: Record<string, string | number | undefined>) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) {
        if (value !== undefined && value !== '') params.set(name, String(value));
    }
    return params.size ? `${path}?${params}` : path;
}
