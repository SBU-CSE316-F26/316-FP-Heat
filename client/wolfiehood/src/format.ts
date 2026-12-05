const moneyFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const numberFormatter = new Intl.NumberFormat('en-US');

export function money(value: number | null | undefined, currency = 'USD') {
    if (value == null) return '—';
    if (currency === 'USD') return moneyFormatter.format(value);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code' }).format(value);
}

export function number(value: number | null | undefined) {
    return value == null ? '—' : numberFormatter.format(value);
}

export function percent(value: number | null | undefined) {
    return value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export function changeClass(value: number | null | undefined) {
    if (value == null || value === 0) return undefined;
    return value > 0 ? 'change-positive' : 'change-negative';
}

export function ratingLabel(rating: string) {
    return rating.toLowerCase().split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
}
