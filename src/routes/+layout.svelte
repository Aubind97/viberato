<script lang="ts">
	import '../app.css';
	import { onNavigate } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import DeviceChip from '#lib/components/DeviceChip.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import { t } from '#lib/i18n.ts';
	import { seedSample } from '#lib/import.svelte.ts';
	import { enableMidi } from '#lib/inputs/midi.svelte.ts';
	import { captureErrors, describe, log, logDiagnostics, reportError } from '#lib/log.ts';
	import { db } from '#lib/db.ts';
	import { startSync, sync } from '#lib/sync.svelte.ts';
	import Badge from '#lib/components/Badge.svelte';
	import { account, loadAccount } from '#lib/account.svelte.ts';
	import { SAMPLE_FILE } from '#lib/sample.ts';
	import { loadPrefs, persistPrefs, prefs } from '#lib/prefs.svelte.ts';
	import { applyTheme } from '#lib/theme.ts';
	import { onMount } from 'svelte';

	let { children } = $props();
	let ready = $state(false);
	let collapsed = $state(false);

	const fullscreen = $derived(/\/(practice|edit|import)(\/|$)/.test(page.url.pathname));
	const nav: {
		href: '/' | '/exercises' | '/devices' | '/stats' | '/settings';
		icon: IconName;
		label: string;
	}[] = $derived([
		{ href: '/', icon: 'library', label: t('nav.library') },
		{ href: '/exercises', icon: 'exercise', label: t('nav.exercises') },
		{ href: '/devices', icon: 'devices', label: t('nav.devices') },
		...(account.name ? [{ href: '/stats' as const, icon: 'stats' as const, label: t('nav.stats') }] : []),
		{ href: '/settings', icon: 'settings', label: t('nav.settings') }
	]);

	onMount(() => {
		captureErrors();
		void logDiagnostics(() => db.open());
		loadPrefs()
			.catch((e) => reportError('Loading settings', e))
			.finally(() => (ready = true));
		void startSync().then(loadAccount);
		seedSample(asset(SAMPLE_FILE)).catch((e) => reportError('Adding the sample piece', e));
		void enableMidi();
		if ('serviceWorker' in navigator && !import.meta.env.DEV)
			navigator.serviceWorker
				.register(resolve('/') + 'sw.js')
				.catch((e) => log('warn', `Service worker: ${describe(e)}`));
		const system = matchMedia('(prefers-color-scheme: dark)');
		const follow = () => prefs.theme === 'system' && applyTheme('system');
		system.addEventListener('change', follow);
		return () => system.removeEventListener('change', follow);
	});

	$effect(() => {
		if (ready) persistPrefs();
	});

	$effect(() => {
		if (ready) applyTheme(prefs.theme);
	});

	onNavigate((navigation) => {
		if (!document.startViewTransition) return;
		return new Promise((done) => {
			const vt = document.startViewTransition(async () => {
				done();
				await navigation.complete;
			});
			// A newer navigation skips this transition (AbortError); that is expected, not an error.
			const ignore = () => {};
			vt.ready.catch(ignore);
			vt.updateCallbackDone.catch(ignore);
			vt.finished.catch(ignore);
		});
	});
</script>

{#if ready}
	<!-- One render site for children, so a route never remounts when the sidebar toggles. -->
	<div class={fullscreen ? 'contents' : 'flex min-h-dvh'}>
		{#if !fullscreen}
			<aside
				class="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar p-3 transition-[width] md:flex {collapsed
					? 'w-[4.25rem]'
					: 'w-60'}"
			>
				<div class="mb-6 flex items-center gap-3 px-1 pt-1">
					<span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink">
						<Icon name="library" size={18} />
					</span>
					{#if !collapsed}<span class="text-lg font-bold tracking-tight">{t('app.name')}</span>{/if}
				</div>
				<nav class="flex flex-col gap-1">
					{#each nav as item (item.href)}
						{@const active = page.url.pathname === resolve(item.href)}
						<a
							href={resolve(item.href)}
							class="flex h-11 items-center gap-3 rounded-xl px-3 text-[0.95rem] font-medium transition-colors {active
								? 'border border-border bg-surface font-semibold'
								: 'hover:bg-surface-2'}"
							aria-current={active ? 'page' : undefined}
						>
							<Icon name={item.icon} />
							{#if !collapsed}{item.label}{/if}
						</a>
					{/each}
				</nav>
				<div class="mt-auto flex flex-col gap-2">
					<DeviceChip compact={collapsed} />
					{#if sync.enabled}
						{@const label = account.name ?? t('account.login')}
						<a
							href="{resolve('/settings')}#account"
							class="flex h-10 items-center gap-2 rounded-full px-1 text-sm font-semibold hover:bg-surface-2"
							title={label}
							aria-label={t('account.title')}
						>
							{#if account.name}
								<Badge title={account.name} size={32} />
							{:else}
								<span
									class="flex size-8 items-center justify-center rounded-xl border border-border bg-surface text-muted"
									><Icon name="user" size={18} /></span
								>
							{/if}
							{#if !collapsed}<span class="truncate">{label}</span>{/if}
						</a>
					{/if}
					<button
						class="icon-btn self-start"
						onclick={() => (collapsed = !collapsed)}
						aria-label={t('nav.collapse')}
					>
						<Icon name="sidebar" size={18} />
					</button>
				</div>
			</aside>
		{/if}
		<div class={fullscreen ? 'contents' : 'flex min-w-0 flex-1 flex-col pb-20 md:pb-0'}>
			{@render children()}
		</div>
		{#if !fullscreen}
			<nav
				class="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-border bg-sidebar/95 py-2 backdrop-blur md:hidden"
			>
				{#each nav as item (item.href)}
					<a href={resolve(item.href)} class="flex flex-col items-center gap-0.5 px-4 text-xs font-medium">
						<Icon name={item.icon} />{item.label}
					</a>
				{/each}
			</nav>
		{/if}
	</div>
{/if}
<Toasts />
