<script lang="ts">
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/Icon.svelte';
	import { t } from '#lib/i18n.ts';
	import { clearLog, readLog } from '#lib/log.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let entries = $state(readLog().reverse());
	const stamp = (at: number) => new Date(at).toLocaleString();
	const text = () => entries.map((e) => `[${stamp(e.at)}] ${e.level.toUpperCase()} ${e.message}`).join('\n');

	async function copy() {
		await navigator.clipboard.writeText(text());
		toast(t('logs.copied'), 'success');
	}
</script>

<svelte:head><title>{t('logs.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<div class="flex items-center gap-2">
		<a class="icon-btn" href={resolve('/settings')} aria-label={t('settings.title')}><Icon name="back" /></a>
		<h1 class="flex-1 text-4xl">{t('logs.title')}</h1>
		<button class="pill-outline" onclick={copy} disabled={!entries.length}>{t('logs.copy')}</button>
		<button class="pill-ghost" onclick={() => (clearLog(), (entries = []))} disabled={!entries.length}
			>{t('logs.clear')}</button
		>
	</div>

	{#if entries.length}
		<ul class="mt-6 flex flex-col gap-2">
			{#each entries as e, i (i)}
				<li class="card p-3 font-mono text-xs {e.level === 'error' ? 'border-danger' : ''}">
					<p class="mb-1 {e.level === 'error' ? 'text-danger' : 'text-muted'}">
						{stamp(e.at)} · {e.level}
					</p>
					<pre class="break-words whitespace-pre-wrap">{e.message}</pre>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="mt-6 text-muted">{t('logs.empty')}</p>
	{/if}
</main>
