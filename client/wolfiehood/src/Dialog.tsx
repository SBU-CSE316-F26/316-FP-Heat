import { useEffect, useId, useRef, type ReactNode } from 'react';

export default function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
    const node = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    useEffect(() => {
        const dialog = node.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return <dialog aria-labelledby={titleId} ref={node} onCancel={event => {
        event.preventDefault();
        close();
    }}>
        <h2 id={titleId}>{title}</h2>
        {children}
    </dialog>;
}
