import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { AVATAR_TYPES, MAX_AVATAR_BYTES } from '@wolfie-lists/shared';
import type { RegisterRequest, UpdateAccountRequest } from '@wolfie-lists/shared/wolfiehood';
import { api, ApiError, json, type Account } from './api';
import { useAuth } from './Auth';
import PageHeading from './PageHeading';

type Submit = (data: FormData) => Promise<void>;

function AccountForm({ title, action, submit, children, cancel }: {
    title: string; action: string; submit: Submit; children: ReactNode; cancel?: string;
}) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setError('');
        setPending(true);
        try {
            await submit(data);
        } catch (failure) {
            if (failure instanceof ApiError && Object.keys(failure.fields).length) {
                setError(Object.values(failure.fields).join(' '));
            } else {
                setError(failure instanceof Error ? failure.message : 'Could not save your changes.');
            }
        } finally {
            setPending(false);
        }
    }

    return <section className="account-card">
        <PageHeading title={title} />
        <form className="account-form" onSubmit={onSubmit}>
            {children}
            {error && <p role="alert">{error}</p>}
            <div className="form-actions">
                <button type="submit" className="button primary" disabled={pending}>{action}</button>
                {cancel && <Link to={cancel}>Cancel</Link>}
            </div>
        </form>
    </section>;
}

function field(data: FormData, name: string): string {
    return String(data.get(name) ?? '');
}

async function readAvatar(data: FormData): Promise<string | null | undefined> {
    if (data.get('removeAvatar')) return null;
    const file = data.get('avatar');
    if (!(file instanceof File) || !file.name) return undefined;
    if (file.size === 0 || file.size >= MAX_AVATAR_BYTES || !AVATAR_TYPES.includes(file.type)) {
        throw new Error('Choose a PNG, JPEG or WebP image smaller than 1 MB.');
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read your avatar.'));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
    });
}

function PasswordField({ label, name, current = false, required = false }: {
    label: string; name: string; current?: boolean; required?: boolean;
}) {
    const [visible, setVisible] = useState(false);
    return <div className="password-field">
        <label>{label}
            <input name={name} type={visible ? 'text' : 'password'} required={required}
                minLength={required && !current ? 8 : undefined} autoComplete={current ? 'current-password' : 'new-password'} />
        </label>
        <button type="button" onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
            {visible ? 'Hide' : 'Show'}
        </button>
    </div>;
}

export function LoginPage() {
    const auth = useAuth();
    const navigate = useNavigate();

    return <AccountForm title="Log In" action="Log In" cancel="/" submit={async (data) => {
        await auth.login(field(data, 'email'), field(data, 'password'));
        navigate('/portfolio', { replace: true });
    }}>
        <label>Email<input type="email" name="email" autoComplete="email" required /></label>
        <PasswordField label="Password" name="password" current required />
    </AccountForm>;
}

export function RegisterPage() {
    const navigate = useNavigate();
    return <AccountForm title="Create Account" action="Create Account" cancel="/" submit={async (data) => {
        const registration: RegisterRequest = {
            email: field(data, 'email'), username: field(data, 'username'),
            password: field(data, 'password'), passwordConfirmation: field(data, 'passwordConfirmation'),
            avatarDataUrl: (await readAvatar(data)) ?? undefined
        };
        await api('/auth/register', json('POST', registration));
        navigate('/login', { replace: true });
    }}>
        <label>Email<input type="email" name="email" maxLength={254} autoComplete="email" required /></label>
        <label>Username<input name="username" maxLength={40} autoComplete="nickname" required /></label>
        <PasswordField label="Password" name="password" required />
        <PasswordField label="Confirm password" name="passwordConfirmation" required />
        <label>Avatar<input type="file" name="avatar" accept={AVATAR_TYPES.join(',')} /></label>
    </AccountForm>;
}

export function EditAccountPage() {
    const auth = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const from: unknown = location.state?.returnTo;
    const returnTo = typeof from === 'string' && /^\/(?![\/\\])/.test(from) && from !== '/account/edit'
        ? from : '/portfolio';
    const user = auth.user;
    if (!user) return null;

    return <AccountForm title="Edit Account" action="Complete" cancel={returnTo} submit={async (data) => {
        const update: UpdateAccountRequest = {
            username: field(data, 'username'), sharePortfolio: data.get('sharePortfolio') === 'on',
            avatarDataUrl: await readAvatar(data),
            currentPassword: field(data, 'currentPassword') || undefined,
            newPassword: field(data, 'newPassword') || undefined,
            newPasswordConfirmation: field(data, 'newPasswordConfirmation') || undefined
        };
        auth.setUser(await api<Account>('/account', json('PATCH', update)));
        navigate(returnTo);
    }}>
        <label>Email<input type="email" value={user.email} readOnly /></label>
        <label>Username<input name="username" defaultValue={user.username} maxLength={40} required /></label>
        {user.avatarUrl && <img className="account-avatar" src={user.avatarUrl} alt="" />}
        <label>Avatar<input type="file" name="avatar" accept={AVATAR_TYPES.join(',')} /></label>
        {user.avatarUrl && <label className="check-field"><input type="checkbox" name="removeAvatar" /> Remove avatar</label>}
        <PasswordField label="Current password" name="currentPassword" current />
        <PasswordField label="New password" name="newPassword" />
        <PasswordField label="Confirm new password" name="newPasswordConfirmation" />
        <label className="check-field"><input type="checkbox" name="sharePortfolio" defaultChecked={user.sharePortfolio} /> Share Portfolio</label>
    </AccountForm>;
}
