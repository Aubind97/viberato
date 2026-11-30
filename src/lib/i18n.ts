import { en, type Dictionary } from './i18n/en';

type Leaves<T, P extends string = ''> = {
	[K in keyof T & (string | number)]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & (string | number)];

export type TKey = Leaves<Dictionary>;

// ponytail: single locale; add a `locale` rune and a dictionary map when a second language lands.
const dict: Dictionary = en;
export const locale = 'en';

export function t(key: TKey, params?: Record<string, string | number>): string {
	let s = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dict);
	if (typeof s !== 'string') return key;
	if (params) for (const [k, v] of Object.entries(params)) s = (s as string).replaceAll(`{${k}}`, String(v));
	return s as string;
}
