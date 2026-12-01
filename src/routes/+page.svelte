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
	import { account, fetchPractice } from '#lib/account.svelte.ts';
	import { localDay, practiceStats } from '#lib/core/stats.ts';
	import { log } from '#lib/log.ts';
	import { prefs, type LibrarySort } from '#lib/prefs.svelte.ts';
	import { Popover } from 'bits-ui';
	import type { StoredScore } from '#lib/core/library.ts';

	const scores = liveQuery(liveScores);
	const last = liveQuery(() => db.progress.orderBy('openedAt').last());

	/** Best mastery per piece, when logged in to the server. */
	let mastery = $state(new Map<string, number>());
	$effect(() => {
		if (!account.name) return void (mastery = new Map());
		fetchPractice()
			.then((e) => {
				const pieces = practiceStats(e, localDay()).pieces;
				mastery = new Map(
					pieces.flatMap((p) => (p.bestMastery === null ? [] : [[p.scoreId, p.bestMastery]]))
				);
			})
			.catch(() => log('warn', 'Mastery not loaded'));
	});

	let query = $state('');
	let input: HTMLInputElement;
	let importing = $state(false);

	const selected = $derived(page.url.searchParams.get('piece'));
	const SORTS = ['name', 'mastery', 'difficulty', 'duration'] as const;
	const sort = $derived<(typeof SORTS)[number]>(
		SORTS.find((s) => s === prefs.librarySort) ?? (account.name ? 'mastery' : 'name')
	);
	// Unknown values (no mastery yet, unset difficulty) go last.
	const sortKey: Record<Exclude<LibrarySort, 'auto' | 'name'>, (s: StoredScore) => number> = {
		mastery: (s) => -(mastery.get(s.id) ?? -1),
		difficulty: (s) => s.difficulty || Infinity,
		duration: (s) => s.stats?.duration ?? Infinity
	};
	const filtered = $derived.by(() => {
		const list = ($scores ?? []).filter((s) =>
			`${s.title} ${s.composer}`.toLowerCase().includes(query.trim().toLowerCase())
		);
		if (sort === 'name') return list.toSorted((a, b) => a.title.localeCompare(b.title, locale));
		const key = sortKey[sort];
		return list.toSorted((a, b) => key(a) - key(b) || a.title.localeCompare(b.title, locale));
	});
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
			<div class="flex items-center gap-2">
				<label class="flex h-10 w-64 items-center gap-2 rounded-full border border-border bg-surface px-3">
					<Icon name="search" size={16} class="text-muted" />
					<input
						class="min-w-0 flex-1 bg-transparent text-sm outline-none"
						placeholder={t('library.search')}
						bind:value={query}
					/>
				</label>
				<Popover.Root>
					<Popover.Trigger class="icon-btn" aria-label={t('library.sort')} title={t('library.sort')}
						><Icon name="sort" size={18} /></Popover.Trigger
					>
					<Popover.Portal>
						<Popover.Content class="z-50 flex w-52 flex-col card p-1.5 shadow-lg" sideOffset={8} align="end">
							{#each SORTS as s (s)}
								<button
									class="flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"
									role="menuitemradio"
									aria-checked={sort === s}
									onclick={() => (prefs.librarySort = s)}
									>{t(`library.sorts.${s}`)}{#if sort === s}<Icon name="check" size={16} />{/if}</button
								>
							{/each}
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>
			</div>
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
							<span class="flex items-center gap-2 truncate text-sm text-muted">
								{[s.composer, s.stats && duration(s.stats.duration)].filter(Boolean).join(' · ')}
								{#if s.difficulty}
									<Level level={s.difficulty} max={5} label="{t('piece.difficulty')} {s.difficulty}" />
								{/if}
							</span>
						</span>
						{#if mastery.has(s.id)}
							<span class="font-mono text-sm font-semibold" title={t('stats.mastery')}
								>{Math.round(mastery.get(s.id)! * 100)}%</span
							>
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
