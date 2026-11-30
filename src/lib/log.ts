import { t } from './i18n';
import { toast } from './toasts.svelte';

export type LogLevel = 'info' | 'warn' | 'error';
export interface LogEntry {
	at: number;
	level: LogLevel;
	message: string;
}

// localStorage, not IndexedDB: the log must survive a broken database.
const KEY = 'viberato:log';
const MAX = 300;
const SLOW_MS = 5000;

export function readLog(): LogEntry[] {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '[]');
	} catch {
		return [];
	}
}

export function log(level: LogLevel, message: string) {
	(level === 'error' ? console.error : level === 'warn' ? console.warn : console.info)(message);
	try {
		localStorage.setItem(KEY, JSON.stringify([...readLog(), { at: Date.now(), level, message }].slice(-MAX)));
	} catch {
		// storage full or blocked: the console still has it
	}
}

export function clearLog() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// nothing to clear
	}
}

export const describe = (e: unknown) =>
	e instanceof Error ? `${e.name}: ${e.message}${e.stack ? `\n${e.stack}` : ''}` : String(e);

/** Logs and toasts an error the user should know about. */
export function reportError(context: string, e: unknown) {
	log('error', `${context}: ${describe(e)}`);
	toast(t('logs.failed', { error: e instanceof Error ? e.message : String(e) }), 'danger', 6000);
}

/** Resolves like `promise`, and logs a warning if it hasn't settled after a few seconds. */
export function watch<T>(label: string, promise: Promise<T>): Promise<T> {
	const timer = setTimeout(() => log('warn', `${label} still pending after ${SLOW_MS / 1000}s`), SLOW_MS);
	return promise.finally(() => clearTimeout(timer));
}

export function captureErrors() {
	window.addEventListener('error', (e) => reportError('Uncaught error', e.error ?? e.message));
	window.addEventListener('unhandledrejection', (e) => reportError('Unhandled rejection', e.reason));
}

export async function logDiagnostics(openDb: () => Promise<unknown>) {
	const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
	const persisted = await navigator.storage?.persisted?.().catch(() => undefined);
	const mb = (n?: number) => (n === undefined ? '?' : `${(n / 1e6).toFixed(1)} MB`);
	log(
		'info',
		[
			`Start ${location.href}`,
			navigator.userAgent,
			`indexedDB: ${'indexedDB' in globalThis}, CompressionStream: ${'CompressionStream' in globalThis}`,
			`storage: ${mb(estimate?.usage)} used of ${mb(estimate?.quota)}, persisted: ${persisted ?? '?'}`
		].join('\n')
	);
	const start = performance.now();
	try {
		await watch('Database open', openDb());
		log('info', `Database open in ${Math.round(performance.now() - start)} ms`);
	} catch (e) {
		log('error', `Database open failed: ${describe(e)}`);
	}
}
