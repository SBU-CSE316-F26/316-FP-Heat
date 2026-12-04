import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { AVATAR_TYPES, MAX_AVATAR_BYTES } from '@wolfie-lists/shared';
import type { RegisterRequest, UpdateAccountRequest } from '@wolfie-lists/shared/wolfiehood';
import { api, ApiError, json, type Account } from './api';
import { useAuth } from './Auth';
import { validateAccount, type AccountMode, type FieldErrors } from './accountValidation';
import PageHeading from './PageHeading';

type Submit = (data: FormData) => Promise<void>;

const FieldContext = createContext<FieldErrors>({});

function FieldError({ name }: { name: string }) {
    const errors = useContext(FieldContext);
    return errors[name] ? <span className="field-error" id={name + '-error'} role="alert">{errors[name]}</span> : null;
}

function Field({ name, label, type = 'text', initial, readOnly = false, maxLength }: {
    name: string; label: string; type?: string; initial?: string; readOnly?: boolean; maxLength?: number;
}) {
    const errors = useContext(FieldContext);
    return <label>{label}<input aria-label={label} name={name} type={type} defaultValue={initial} readOnly={readOnly}
        autoComplete={type === 'email' ? 'email' : name === 'username' ? 'nickname' : undefined}
        maxLength={maxLength} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? name + '-error' : undefined} />
        <FieldError name={name} />
    </label>;
}

function AvatarField() {
    const errors = useContext(FieldContext);
    return <label>Avatar<input aria-label="Avatar" type="file" name="avatar" accept={AVATAR_TYPES.join(',')}
        aria-invalid={!!errors.avatar} aria-describedby={errors.avatar ? 'avatar-error' : undefined} />
        <FieldError name="avatar" />
    </label>;
}

function AccountForm({ title, action, submit, children, cancel, mode }: {
    title: string; action: string; submit: Submit; children: ReactNode; cancel?: string; mode: AccountMode;
}) {
    const form = useRef<HTMLFormElement>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [fields, setFields] = useState<FieldErrors>({});
    const [valid, setValid] = useState(false);
    const touched = useRef(new Set<string>());

    function validate(data: FormData) {
        const errors = validateAccount(data, mode);
        setValid(Object.keys(errors).length === 0);
        const visible = Object.fromEntries(Object.entries(errors).filter(([name]) =>
            touched.current.has(name) || name.endsWith('Confirmation')));
        setFields(visible);
        return errors;
    }

    useEffect(() => {
        if (form.current) setValid(Object.keys(validateAccount(new FormData(form.current), mode)).length === 0);
    }, [mode]);

    function changed(event: FormEvent<HTMLFormElement>) {
        const input = event.target;
        if (input instanceof HTMLInputElement) touched.current.add(input.name);
        setError('');
        validate(new FormData(event.currentTarget));
    }

    async function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const errors = validateAccount(data, mode);
        if (pending || Object.keys(errors).length) {
            setFields(errors);
            return;
        }
        setError('');
        setFields({});
        setPending(true);
        try {
            await submit(data);
        } catch (failure) {
            if (failure instanceof ApiError && Object.keys(failure.fields).length) {
                const mapped = { ...failure.fields };
                if (mapped.avatarDataUrl) { mapped.avatar = mapped.avatarDataUrl; delete mapped.avatarDataUrl; }
                setFields(mapped);
            } else if (failure instanceof ApiError && failure.status === 409 && mode === 'register') {
                setFields({ email: failure.message });
            } else if (failure instanceof ApiError && failure.status === 401) {
                setFields({ [mode === 'edit' ? 'currentPassword' : 'password']: failure.message });
            } else {
                setError(failure instanceof Error ? failure.message : 'Could not save your changes.');
            }
        } finally {
            setPending(false);
        }
    }

    return <section className="account-card">
        <PageHeading title={title} />
        <FieldContext.Provider value={fields}>
            <form className="account-form" ref={form} noValidate onSubmit={onSubmit} onInput={changed} onChange={changed}>
                <fieldset disabled={pending} className="account-form editor-body">
                    {children}
                    {error && <p role="alert">{error}</p>}
                    <div className="form-actions">
                        <button type="submit" className="button primary" disabled={pending || !valid}>{action}</button>
                        {cancel && <Link to={cancel}>Cancel</Link>}
                    </div>
                </fieldset>
            </form>
        </FieldContext.Provider>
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
        throw new ApiError(400, 'Invalid avatar.', { avatar: 'Choose a PNG, JPEG or WebP image smaller than 1 MB.' });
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
    const errors = useContext(FieldContext);
    return <div className="password-field">
        <label>{label}
            <input aria-label={label} name={name} type={visible ? 'text' : 'password'} required={required}
                aria-invalid={!!errors[name]} aria-describedby={errors[name] ? name + '-error' : undefined}
                minLength={required && !current ? 8 : undefined} autoComplete={current ? 'current-password' : 'new-password'} />
            <FieldError name={name} />
        </label>
        <button type="button" onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
            {visible ? 'Hide' : 'Show'}
        </button>
    </div>;
}

export function LoginPage() {
    const auth = useAuth();
    const navigate = useNavigate();

    return <AccountForm mode="login" title="Log In" action="Log In" cancel="/" submit={async (data) => {
        await auth.login(field(data, 'email'), field(data, 'password'));
        navigate('/portfolio', { replace: true });
    }}>
        <Field label="Email" name="email" type="email" maxLength={254} />
        <PasswordField label="Password" name="password" current required />
    </AccountForm>;
}

export function RegisterPage() {
    const navigate = useNavigate();
    return <AccountForm mode="register" title="Create Account" action="Create Account" cancel="/" submit={async (data) => {
        const registration: RegisterRequest = {
            email: field(data, 'email'), username: field(data, 'username'),
            password: field(data, 'password'), passwordConfirmation: field(data, 'passwordConfirmation'),
            avatarDataUrl: (await readAvatar(data)) ?? undefined
        };
        await api('/auth/register', json('POST', registration));
        navigate('/login', { replace: true });
    }}>
        <Field label="Email" name="email" type="email" maxLength={254} />
        <Field label="Username" name="username" maxLength={40} />
        <PasswordField label="Password" name="password" required />
        <PasswordField label="Confirm password" name="passwordConfirmation" required />
        <AvatarField />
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

    return <AccountForm mode="edit" title="Edit Account" action="Complete" cancel={returnTo} submit={async (data) => {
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
        <Field label="Email" name="email" type="email" initial={user.email} readOnly />
        <Field label="Username" name="username" initial={user.username} maxLength={40} />
        {user.avatarUrl && <img className="account-avatar" src={user.avatarUrl} alt="" />}
        <AvatarField />
        {user.avatarUrl && <label className="check-field"><input type="checkbox" name="removeAvatar" /> Remove avatar</label>}
        <PasswordField label="Current password" name="currentPassword" current />
        <PasswordField label="New password" name="newPassword" />
        <PasswordField label="Confirm new password" name="newPasswordConfirmation" />
        <label className="check-field"><input type="checkbox" name="sharePortfolio" defaultChecked={user.sharePortfolio} /> Share Portfolio</label>
    </AccountForm>;
}
