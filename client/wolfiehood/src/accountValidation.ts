import { AVATAR_TYPES, MAX_AVATAR_BYTES } from '@wolfie-lists/shared';

export type AccountMode = 'login' | 'register' | 'edit';
export type FieldErrors = Record<string, string>;

export function validateAccount(data: FormData, mode: AccountMode): FieldErrors {
    const errors: FieldErrors = {};
    const text = (name: string) => String(data.get(name) ?? '');
    if (mode !== 'edit') {
        const email = text('email').trim();
        if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = 'Enter a valid email address.';
    }
    if (mode !== 'login' && (!text('username').trim() || text('username').trim().length > 40)) {
        errors.username = 'Enter a username of 1 to 40 characters.';
    }
    const changing = mode === 'edit' && ['currentPassword','newPassword','newPasswordConfirmation'].some(key => text(key));
    if (mode === 'login') {
        if (!text('password')) errors.password = 'Enter your password.';
        else if (new TextEncoder().encode(text('password')).length > 72) errors.password = 'Use at most 72 UTF-8 bytes.';
    } else if (mode === 'register' || changing) {
        const key = mode === 'register' ? 'password' : 'newPassword';
        const confirmation = mode === 'register' ? 'passwordConfirmation' : 'newPasswordConfirmation';
        if (text(key).length < 8 || new TextEncoder().encode(text(key)).length > 72) {
            errors[key] = 'Use at least 8 characters and at most 72 UTF-8 bytes.';
        }
        if (text(key) !== text(confirmation)) errors[confirmation] = 'Passwords must match.';
        if (changing && (!text('currentPassword') || new TextEncoder().encode(text('currentPassword')).length > 72)) {
            errors.currentPassword = 'Enter your current password.';
        }
    }
    const file = data.get('avatar');
    if (!data.get('removeAvatar') && file instanceof File && file.name &&
        (file.size === 0 || file.size >= MAX_AVATAR_BYTES || !AVATAR_TYPES.includes(file.type))) {
        errors.avatar = 'Choose a PNG, JPEG or WebP image smaller than 1 MB.';
    }
    return errors;
}
