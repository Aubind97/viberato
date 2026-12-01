<script lang="ts">
	import { goto } from '$app/navigation';
	import Level from '#lib/components/Level.svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PiecePanel from '#lib/components/PiecePanel.svelte';
	import { db, liveScores } from '#lib/db.ts';
	import { duration } from '#lib/format.ts';
	import { locale, t } from '#lib/i18n.ts';
	import { importQueue, takeSharedFiles } from '#lib/import.svelte.ts';
	import { onMount } from 'svelte';
	import { liveQuery } from 'dexie';

	const scores = liveQuery(liveScores);
	const last = liveQuery(() => db.progress.orderBy('openedAt').last());

	let query = $state('');
	let input: HTMLInputElement;
	let importing = $state(false);

	const selected = $derived(page.url.searchParams.get('piece'));
	const filtered = $derived(
		($scores ?? []).filter((s) =>
			`${s.title} ${s.composer}`.toLowerCase().includes(query.trim().toLowerCase())
		)
	);
	const lastScore = $derived($last && ($scores ?? []).find((s) => s.id === $last.scoreId));

	const hour = new Date().getHours();
	const greeting = t(hour < 12 ? 'greeting.morning' : hour < 18 ? 'greeting.afternoon' : 'greeting.evening');
	const today = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'short' });

	function select(id: string | null) {
		const url = new URL(page.url.href);
		if (id) url.searchParams.set('piece', id);
		else url.searchParams.delete('piece');
		void goto(url, { replaceState: true });
	}

	async function review(files: Iterable<File>) {
		importing = true;
		const added = await importQueue.add(files);
		importing = false;
		if (input) input.value = '';
		if (added) void goto(resolve('/import'));
	}

	onMount(async () => {
		if (page.url.searchParams.has('shared')) await review(await takeSharedFiles());
	});
</script>

<svelte:head><title>{t('library.title')} · {t('app.name')}</title></svelte:head>

<header class="flex items-center justify-end gap-2 border-b border-border px-6 py-3">
	<input
		bind:this={input}
		type="file"
		accept=".mid,.midi,audio/midi"
		multiple
		hidden
		onchange={(e) => e.currentTarget.files?.length && review(e.currentTarget.files)}
	/>
	<button class="pill-accent" onclick={() => input.click()} disabled={importing}>
		<Icon name="plus" size={18} />
		{importing ? t('library.importing') : t('library.import')}
	</button>
</header>

<div class="flex min-h-0 flex-1">
	<main class="mx-auto w-full max-w-3xl flex-1 px-6 py-8 {selected ? 'hidden lg:block' : ''}">
		<h1 class="text-4xl">{greeting}</h1>
		<p class="mt-1 text-muted">{today}</p>

		{#if lastScore}
			<p class="mt-8 mb-2 label">{t('library.continue')}</p>
			<a
				href={resolve('/practice/[id]', { id: lastScore.id })}
				class="flex items-center gap-4 rounded-card bg-inverse p-5 text-inverse-ink"
			>
				<Badge title={lastScore.title} size={52} />
				<span class="min-w-0 flex-1">
					<span class="block truncate text-xl font-bold">{lastScore.title}</span>
					<span class="mt-2 block h-1 overflow-hidden rounded-full bg-inverse-ink/20">
						<span
							class="block h-full bg-accent"
							style:width="{Math.min(
								100,
								(100 * ($last?.position ?? 0)) / (lastScore.stats?.duration || 1)
							)}%"
						></span>
					</span>
				</span>
				<span class="flex size-12 items-center justify-center rounded-full bg-accent text-accent-ink">
					<Icon name="play" />
				</span>
			</a>
		{/if}

		<div class="mt-8 mb-3 flex items-center justify-between gap-4">
			<p class="label">{t('library.pieces')} <span class="text-ink">{filtered.length}</span></p>
			<label class="flex h-10 w-64 items-center gap-2 rounded-full border border-border bg-surface px-3">
				<Icon name="search" size={16} class="text-muted" />
				<input
					class="min-w-0 flex-1 bg-transparent text-sm outline-none"
					placeholder={t('library.search')}
					bind:value={query}
				/>
			</label>
		</div>

		{#if $scores && !$scores.length}
			<button
				class="flex w-full flex-col items-center gap-3 card border-dashed p-10 text-muted"
				onclick={() => input.click()}
			>
				<Icon name="upload" size={28} />
				{t('library.empty')}
			</button>
		{:else if $scores && !filtered.length}
			<p class="py-10 text-center text-muted">{t('library.emptySearch', { q: query })}</p>
		{/if}

		<ul class="flex flex-col gap-2">
			{#each filtered as s (s.id)}
				<li>
					<button
						class="flex w-full items-center gap-4 card p-3 text-left transition-colors hover:bg-surface-2 {selected ===
						s.id
							? 'ring-2 ring-ink'
							: ''}"
						onclick={() => select(s.id)}
					>
						<Badge title={s.title} vt={selected === s.id ? undefined : `badge-${s.id}`} />
						<span class="min-w-0 flex-1">
							<span class="block truncate font-semibold">{s.title}</span>
							<span class="block truncate text-sm text-muted">
								{[
									s.composer,
									s.stats && duration(s.stats.duration),
									s.stats && t('library.notes', { n: s.stats.notes })
								]
									.filter(Boolean)
									.join(' · ')}
							</span>
						</span>
						{#if s.difficulty}
							<Level level={s.difficulty} max={5} label="{t('piece.difficulty')} {s.difficulty}" />
						{/if}
						<Icon name="next" size={18} class="text-muted" />
					</button>
				</li>
			{/each}
		</ul>
	</main>

	{#if selected}
		{#key selected}
			<PiecePanel id={selected} onclose={() => select(null)} />
		{/key}
	{/if}
</div>
