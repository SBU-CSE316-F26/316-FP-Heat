import { useEffect, useRef, useState } from 'react';
import { api } from './api';

interface Loaded<T> {
    path: string;
    data?: T;
    error?: string;
}

export function useLoad<T>(path: string | null) {
    const [current, setCurrent] = useState<Loaded<T>>();
    const [revision, setRevision] = useState(0);
    const activeRequest = useRef<{ path: string; controller: AbortController }>(null);
    useEffect(() => {
        if (path === null) {
            activeRequest.current = null;
            return;
        }
        const controller = new AbortController();
        activeRequest.current = { path, controller };
        void api<T>(path, { signal: controller.signal })
            .then(data => {
                if (!controller.signal.aborted) setCurrent({ path, data });
            })
            .catch(error => {
                if (!controller.signal.aborted) setCurrent({ path, error: error instanceof Error ? error.message : 'Could not load this page.' });
            });
        return () => {
            controller.abort();
            if (activeRequest.current?.controller === controller) activeRequest.current = null;
        };
    }, [path, revision]);

    const result = current?.path === path ? current : undefined;
    return {
        data: result?.data,
        error: result?.error,
        pending: path !== null && result === undefined,
        replace(data: T) {
            if (path === null || activeRequest.current?.path !== path) return;
            activeRequest.current.controller.abort();
            setCurrent({ path, data });
        },
        refresh: () => setRevision(value => value + 1)
    };
}
