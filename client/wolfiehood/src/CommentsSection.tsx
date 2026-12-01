import { useState, type FormEvent } from 'react';
import type { Comment } from '@wolfie-lists/shared/wolfiehood';
import { api, apiPath, json } from './api';
import { useAuth } from './Auth';
import Dialog from './Dialog';
import { InvestorLink } from './ListsPage';
import { useLoad } from './useLoad';

function CommentForm({ label, action, initial = '', submit, close }: {
    label: string; action: string; initial?: string; submit: (text: string) => Promise<void>; close?: () => void;
}) {
    const [text, setText] = useState(initial);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPending(true);
        setError('');
        try {
            await submit(text);
            setText('');
            close?.();
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not save the comment.');
        } finally {
            setPending(false);
        }
    }
    return <form className="account-form comment-form" onSubmit={save}>
        <label>{label}<textarea required maxLength={1000} value={text} onChange={event => setText(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
            <button type="submit" className="button primary" disabled={pending || !text.trim()}>{action}</button>
            {close && <button className="button" type="button" onClick={close} disabled={pending}>Cancel</button>}
        </div>
    </form>;
}

function CommentCard({ item, nested = false, changed }: { item: Comment; nested?: boolean; changed: () => void }) {
    const { user } = useAuth();
    const [editor, setEditor] = useState<'reply' | 'edit' | 'delete' | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const path = '/comments/' + item.id;
    const canEdit = user?.id === item.author.id;

    async function action(url: string, method: string, message: string) {
        setPending(true);
        setError('');
        try {
            await api(url, { method });
            setEditor(null);
            changed();
        } catch {
            setError(message);
        } finally {
            setPending(false);
        }
    }

    return <article className={nested ? 'comment reply' : 'comment'}>
        <p><InvestorLink {...item.author} /> · <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
            {item.edited && ' (edited)'}</p>
        {editor !== 'edit' && <p className="comment-body">{item.body}</p>}
        <div className="form-actions comment-actions">
            <span aria-label="Comment likes">{item.likeCount} {item.likeCount === 1 ? 'like' : 'likes'}</span>
            {user && <button type="button" disabled={pending} aria-pressed={item.likedByCurrentUser}
                onClick={() => void action(path + '/like', item.likedByCurrentUser ? 'DELETE' : 'PUT', 'Could not change the like.')}>
                {item.likedByCurrentUser ? 'Unlike comment' : 'Like comment'}
            </button>}
            {user && !nested && <button type="button" onClick={() => setEditor('reply')}>Reply</button>}
            {canEdit && <>
                <button type="button" onClick={() => setEditor('edit')}>Edit comment</button>
                <button type="button" onClick={() => setEditor('delete')}>Delete comment</button>
            </>}
        </div>
        {error && editor !== 'delete' && <p role="alert">{error}</p>}
        {editor === 'reply' && <CommentForm label="Reply" action="Post Reply"
            submit={async body => { await api(path + '/replies', json('POST', { body })); changed(); }}
            close={() => setEditor(null)} />}
        {editor === 'edit' && <CommentForm label="Edit comment" action="Save Comment" initial={item.body}
            submit={async body => { await api(path, json('PATCH', { body })); changed(); }}
            close={() => setEditor(null)} />}
        {editor === 'delete' && <Dialog title="Delete Comment" close={() => { if (!pending) setEditor(null); }}>
            <p>This permanently deletes the comment and all its replies.</p>
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button type="button" disabled={pending} className="button" onClick={() => setEditor(null)}>Cancel</button>
                <button type="button" disabled={pending} className="button primary"
                    onClick={() => void action(path, 'DELETE', 'Could not delete this comment.')}>Confirm Delete Comment</button>
            </div>
        </Dialog>}
        {item.replies.map(reply => <CommentCard item={reply} key={reply.id} nested changed={changed} />)}
    </article>;
}

export default function CommentsSection({ type, id, onChanged }: {
    type: 'stocks' | 'lists'; id: number; onChanged?: () => void;
}) {
    const { user } = useAuth();
    const [sort, setSort] = useState('newest');
    const path = `/${type}/${id}/comments`;
    const comments = useLoad<{ items: Comment[] }>(apiPath(path, { sort }));
    function changed() { comments.refresh(); onChanged?.(); }

    return <section className="panel">
        <h2>Comments</h2>
        <label className="sort-control">Sort comments <select value={sort} onChange={event => setSort(event.target.value)}>
            <option value="newest">Newest</option><option value="mostLiked">Most liked</option>
        </select></label>
        {user ? <CommentForm label="Comment" action="Post Comment" submit={async body => {
            await api(path, json('POST', { body })); changed();
        }} /> : <p>Log in to join the discussion.</p>}
        {comments.pending && <p role="status">Loading comments…</p>}
        {comments.error && <p role="alert">{comments.error}</p>}
        {comments.data && (comments.data.items.length
            ? comments.data.items.map(item => <CommentCard item={item} key={item.id} changed={changed} />)
            : <p>No comments yet.</p>)}
    </section>;
}
