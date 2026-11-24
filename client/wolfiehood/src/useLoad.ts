import { useEffect, useState } from 'react';
import { api } from './api';

interface Loaded<T> {
    path: string;
    data?: T;
    error?: string;
}

export function useLoad<T>(path: string | null) {
    const [current, setCurrent] = useState<Loaded<T>>();
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        if (path === null) return;
        const controller = new AbortController();
        void api<T>(path, { signal: controller.signal })
            .then(data => {
                if (!controller.signal.aborted) setCurrent({ path, data });
            })
            .catch(error => {
                if (!controller.signal.aborted) setCurrent({ path, error: error instanceof Error ? error.message : 'Could not load this page.' });
            });
        return () => controller.abort();
    }, [path, revision]);

    const result = current?.path === path ? current : undefined;
    return {
        data: result?.data,
        error: result?.error,
        pending: path !== null && result === undefined,
        refresh: () => setRevision(value => value + 1)
    };
}
