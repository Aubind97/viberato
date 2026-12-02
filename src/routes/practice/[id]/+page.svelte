<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Popover } from 'bits-ui';
	import { trackPractice } from '#lib/account.svelte.ts';
	import { audioState } from '#lib/audio.svelte.ts';
	import Badge from '#lib/components/Badge.svelte';
	import DeviceChip from '#lib/components/DeviceChip.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import PerfOverlay from '#lib/components/PerfOverlay.svelte';
	import Range from '#lib/components/Range.svelte';
	import ScoreHud from '#lib/components/ScoreHud.svelte';
	import Segmented from '#lib/components/Segmented.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import Toggle from '#lib/components/Toggle.svelte';
	import { addSection } from '#lib/core/edit.ts';
	import { exerciseById } from '#lib/core/exercises.ts';
	import { PART, type Score } from '#lib/core/score.ts';
	import { barHeat, type BarHeat, type RunStats } from '#lib/core/scoring.ts';
	import RunRecap from '#lib/components/RunRecap.svelte';
	import { db, loadScore, saveScore } from '#lib/db.ts';
	import { Engine } from '#lib/engine.svelte.ts';
	import { practiceGestures } from '#lib/gestures.ts';
	import { t } from '#lib/i18n.ts';
	import { playableRange } from '#lib/inputs/midi.svelte.ts';
	import { inControl } from '#lib/keys.ts';
	import {
		handOptions,
		modeOptions,
		viewOptions,
		CATEGORY_ICONS,
		sensitivityOptions,
		wrongNotesOptions,
		type Hands
	} from '#lib/options.ts';
	import { prefs } from '#lib/prefs.svelte.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import { onMount, untrack } from 'svelte';

	const id = page.params.id!;
	const exercise = exerciseById(id);
	const engine = new Engine();
	let host: HTMLDivElement;
	let score = $state<Score | null>(null);
	let missing = $state(false);
	/** End-of-piece recap; its heat map tints the timeline while it is open. */
	let recap = $state<{ run: RunStats; heat: BarHeat[]; mode: string; sensitivity: string } | null>(null);
	$effect(() => {
		if (engine.ui.playing) recap = null;
	});
	let controls = $state(true);
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	let sectionOpen = $state(false);
	let sectionName = $state('');

	const hands = $derived<Hands>(
		prefs.parts.length === 2 ? 'both' : prefs.parts[0] === PART.left ? 'left' : 'right'
	);
	const setHands = (h: Hands) =>
		(prefs.parts = h === 'both' ? [PART.left, PART.right] : [h === 'left' ? PART.left : PART.right]);

	onMount(() => {
		let off = () => {};
		void (async () => {
			const s = exercise?.build() ?? (await loadScore(id));
			if (!s) return (missing = true);
			if (exercise) setHands(exercise.hands);
			score = s;
			await engine.mount(host);
			const outOfRange = engine.load(s);
			const progress = exercise ? null : await db.progress.get(id);
			if (progress && progress.position < engine.prepared!.duration - 1) engine.seek(progress.position);
			if (outOfRange) toast(t('practice.outOfRange', { n: outOfRange }), 'warning', 6000);
			const onRun = (r: RunStats, bars: Map<number, [number, number]>, pieceEnd: boolean) => {
				if (pieceEnd) {
					recap = {
						run: r,
						heat: barHeat(bars, engine.barTimes(), engine.prepared!.duration),
						mode: prefs.mode,
						sensitivity: prefs.sensitivity
					};
					return;
				}
				toast(
					t('score.runDone', {
						score: r.score.toLocaleString(),
						mastery: Math.round(r.mastery * 100),
						combo: r.maxCombo
					}),
					'success',
					5000
				);
			};
			engine.onRun.add(onRun);
			const stopTracking = trackPractice(id, engine);
			const offGestures = practiceGestures(host, engine, {
				snap: (t) => engine.snap(t, 'beat'),
				onTap: () => (controls = !controls),
				onZoom: (sps) => (prefs.secondsPerScreen = sps)
			});
			off = () => {
				offGestures();
				stopTracking();
			};
		})();
		return () => {
			off();
			if (!exercise)
				void db.progress.put({ scoreId: id, openedAt: Date.now(), position: engine.clock.time() });
			engine.destroy();
		};
	});

	// Keep the screen on; the browser drops the lock whenever the tab is hidden, so take it again on return.
	$effect(() => {
		if (!('wakeLock' in navigator)) return;
		let lock: WakeLockSentinel | null = null;
		let gone = false;
		const acquire = () => {
			if (document.visibilityState !== 'visible') return;
			navigator.wakeLock
				.request('screen')
				.then((l) => (gone ? void l.release() : (lock = l)))
				.catch(() => {});
		};
		acquire();
		document.addEventListener('visibilitychange', acquire);
		return () => {
			gone = true;
			document.removeEventListener('visibilitychange', acquire);
			void lock?.release();
		};
	});

	// Re-apply practice options whenever a preference changes.
	$effect(() => {
		void [prefs.mode, prefs.parts, prefs.sensitivity, prefs.wrongNotes, prefs.speed];
		untrack(() => engine.configure());
	});

	// Re-layout when the active keyboard (and so its calibrated range) changes.
	$effect(() => {
		const [lo, hi] = playableRange();
		untrack(() => {
			if (score && engine.prepared && (lo !== engine.range[0] || hi !== engine.range[1])) engine.load(score);
		});
	});

	// Controls fade out while playing.
	$effect(() => {
		clearTimeout(idleTimer);
		if (prefs.autoHide && engine.ui.playing && controls)
			idleTimer = setTimeout(() => (controls = false), 2500);
		if (!engine.ui.playing) controls = true;
	});

	async function saveSection() {
		if (!score || !engine.loop || !engine.prepared) return;
		addSection(score, engine.prepared.map, engine.loop, sectionName);
		await saveScore($state.snapshot(score) as Score);
		sectionOpen = false;
		sectionName = '';
	}
</script>

<svelte:head><title>{score?.title ?? ''} · {t('app.name')}</title></svelte:head>
<svelte:window
	onkeydown={(e) => {
		if (e.code === 'Space' && !inControl(e)) {
			e.preventDefault();
			engine.toggle();
		}
	}}
/>

<div class="fixed inset-0 overflow-hidden bg-bg select-none">
	<div bind:this={host} class="absolute inset-0 touch-none"></div>

	{#if missing}
		<div class="absolute inset-0 flex flex-col items-center justify-center gap-4">
			<p class="text-muted">{t('common.notFound')}</p>
			<a class="pill-ghost" href={resolve(exercise ? '/exercises' : '/')}>{t('practice.back')}</a>
		</div>
	{/if}

	{#if score}
		<div
			class="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4 transition-opacity duration-300 {controls
				? 'opacity-100'
				: 'opacity-0'}"
		>
			<div
				class="pointer-events-auto flex items-center gap-2 rounded-full border border-border bg-surface/90 p-1 pr-4 shadow-sm backdrop-blur"
			>
				<a class="icon-btn" href={resolve(exercise ? '/exercises' : '/')} aria-label={t('practice.back')}
					><Icon name="back" /></a
				>
				<Badge
					title={exercise?.category ?? score.title}
					icon={exercise && CATEGORY_ICONS[exercise.category]}
					size={32}
					vt="badge-{id}"
				/>
				<span class="max-w-[40vw] truncate font-semibold">{score.title}</span>
			</div>
			<div class="pointer-events-auto flex items-center gap-2">
				{#if engine.ui.waiting}
					<span class="pill h-10 bg-inverse text-inverse-ink">{t('practice.waiting')}</span>
				{/if}
				{#if !audioState.ready && audioState.total}
					<span class="pill-outline"
						>{t('practice.loadingSound', {
							p: Math.round((100 * audioState.loaded) / audioState.total)
						})}</span
					>
				{/if}
				<DeviceChip />
			</div>
		</div>

		{#if engine.ui.run}
			<div class="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2">
				<ScoreHud run={engine.ui.run} />
			</div>
		{/if}

		<button
			class="absolute top-4 right-4 z-10 icon-btn shadow-sm transition-opacity {controls
				? 'pointer-events-none opacity-0'
				: 'opacity-60'}"
			onclick={() => (controls = true)}
			aria-label={t('practice.showControls')}><Icon name="eye" size={18} /></button
		>

		<div
			class="absolute inset-x-4 bottom-[calc(var(--kb,0px)+1rem)] mx-auto max-w-5xl rounded-3xl border border-border bg-surface/95 p-3 shadow-lg backdrop-blur transition-all duration-300 {controls
				? 'opacity-100'
				: 'pointer-events-none translate-y-4 opacity-0'}"
			style:--kb="{engine.ui.keyboardHeight}px"
			role="toolbar"
			tabindex="-1"
			onpointerdown={() => clearTimeout(idleTimer)}
		>
			<div class="mb-3 flex flex-wrap items-center gap-2">
				<button
					class="flex size-12 items-center justify-center rounded-full border border-ink bg-accent text-accent-ink"
					onclick={() => engine.toggle()}
					aria-label={engine.ui.playing ? t('practice.pause') : t('practice.play')}
				>
					<Icon name={engine.ui.playing ? 'pause' : 'play'} size={22} />
				</button>
				<button
					class="icon-btn"
					onclick={() => engine.seek(engine.loop?.[0] ?? 0)}
					aria-label={t('practice.restart')}
				>
					<Icon name="restart" size={18} />
				</button>
				<div class="w-64">
					<Segmented size="sm" label={t('practice.mode')} options={modeOptions} bind:value={prefs.mode} />
				</div>
				{#if prefs.mode !== 'listen'}
					<div class="w-64">
						<Segmented
							size="sm"
							label={t('practice.hands')}
							options={handOptions}
							bind:value={() => hands, setHands}
						/>
					</div>
				{/if}

				<div class="ml-auto flex items-center gap-2">
					<div class="flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label={t('settings.view')}>
						{#each viewOptions as o (o.value)}
							<button
								class="flex size-8 items-center justify-center rounded-full transition-colors {prefs.view ===
								o.value
									? 'bg-surface text-ink shadow-sm'
									: 'text-muted hover:text-ink'}"
								role="radio"
								aria-checked={prefs.view === o.value}
								aria-label={o.label}
								title={o.label}
								onclick={() => (prefs.view = o.value)}><Icon name={o.icon} size={18} /></button
							>
						{/each}
					</div>
					<Popover.Root>
						<Popover.Trigger class="pill-ghost h-9 font-mono"
							>{Math.round(prefs.speed * 100)}%</Popover.Trigger
						>
						<Popover.Portal>
							<Popover.Content class="z-50 w-80 card p-4 shadow-lg" sideOffset={8}>
								<Range label={t('practice.speed')} bind:value={prefs.speed} min={0.1} max={1.5} step={0.05} />
								{#if prefs.view === 'falling'}
									<Range
										label={t('practice.zoom')}
										bind:value={
											() => prefs.secondsPerScreen,
											(v) => (prefs.secondsPerScreen = engine.secondsPerScreen = v)
										}
										min={1.5}
										max={8}
										step={0.5}
										format={(v) => `${v}s`}
									/>
								{:else}
									<Toggle label={t('settings.timeSpacing')} bind:checked={prefs.timeSpacing} />
								{/if}
								{#if prefs.view === 'mixed'}
									<Range label={t('practice.notesOpacity')} bind:value={prefs.notesOpacity} min={0.1} />
								{/if}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>

					<Popover.Root>
						<Popover.Trigger class="icon-btn size-9" aria-label={t('practice.sound')}
							><Icon name="volume" size={18} /></Popover.Trigger
						>
						<Popover.Portal>
							<Popover.Content class="z-50 flex w-96 flex-col gap-3 card p-4 shadow-lg" sideOffset={8}>
								<Range label={t('practice.autoVolume')} bind:value={prefs.autoVolume} />
								<Range label={t('practice.guideVolume')} bind:value={prefs.guideVolume} />
								<Toggle label={t('practice.toPiano')} bind:checked={prefs.autoToPiano} />
								<Toggle label={t('practice.toMidi')} bind:checked={prefs.autoToMidi} />
								{#if prefs.mode !== 'listen'}
									<p class="mt-2 label">{t('sensitivity.title')}</p>
									<Segmented
										size="sm"
										label={t('sensitivity.title')}
										options={sensitivityOptions}
										bind:value={prefs.sensitivity}
									/>
									<p class="mt-2 label">{t('wrongNotes.title')}</p>
									<Segmented
										size="sm"
										label={t('wrongNotes.title')}
										options={wrongNotesOptions}
										bind:value={prefs.wrongNotes}
									/>
								{/if}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>

					<Popover.Root>
						<Popover.Trigger
							class="icon-btn size-9 {prefs.metronome || prefs.countIn ? 'bg-inverse text-inverse-ink' : ''}"
							aria-label={t('practice.metronome')}><Icon name="metronome" size={18} /></Popover.Trigger
						>
						<Popover.Portal>
							<Popover.Content class="z-50 flex w-80 flex-col gap-3 card p-4 shadow-lg" sideOffset={8}>
								<Toggle label={t('practice.metronome')} bind:checked={prefs.metronome} />
								<Toggle label={t('practice.countIn')} bind:checked={prefs.countIn} />
								<Range label={t('practice.metronomeVolume')} bind:value={prefs.metronomeVolume} />
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
					{#if engine.loop}
						<button
							class="icon-btn size-9 {prefs.repeatRange ? 'bg-inverse text-inverse-ink' : ''}"
							onclick={() => (prefs.repeatRange = !prefs.repeatRange)}
							aria-pressed={prefs.repeatRange}
							aria-label={t('practice.repeat')}><Icon name="restart" size={16} /></button
						>
						{#if !exercise}
							<button class="pill-ghost h-9" onclick={() => (sectionOpen = true)}
								>{t('practice.saveSection')}</button
							>
						{/if}
						<button
							class="icon-btn size-9"
							onclick={() => engine.setLoop(null)}
							aria-label={t('practice.clearLoop')}
						>
							<Icon name="x" size={16} />
						</button>
					{:else}
						<button class="icon-btn size-9" aria-label={t('practice.loop')} onclick={() => engine.loopBars(4)}
							><Icon name="loop" size={18} /></button
						>
					{/if}
					<button
						class="icon-btn size-9"
						onclick={() => (controls = false)}
						aria-label={t('practice.hideControls')}
					>
						<Icon name="eyeOff" size={18} />
					</button>
				</div>
			</div>
			<Timeline {engine} sections={score.sections} simple={prefs.timeline === 'simple'} />
		</div>
	{/if}

	{#if recap}
		<div class="absolute inset-x-0 top-20 z-20 flex justify-center">
			<RunRecap
				run={recap.run}
				heat={recap.heat}
				prepared={engine.prepared!}
				mode={recap.mode}
				sensitivity={recap.sensitivity}
				onClose={() => (recap = null)}
				onAgain={() => {
					recap = null;
					engine.seek(engine.loop?.[0] ?? 0);
					void engine.play();
				}}
			/>
		</div>
	{/if}

	{#if import.meta.env.DEV}<PerfOverlay stats={engine.ui.stats} />{/if}
</div>

<Modal bind:open={sectionOpen} title={t('practice.saveSection')}>
	<input
		class="h-11 w-full rounded-xl border border-border bg-surface px-3"
		placeholder={t('practice.sectionName')}
		bind:value={sectionName}
		onkeydown={(e) => e.key === 'Enter' && saveSection()}
	/>
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (sectionOpen = false)}>{t('common.cancel')}</button>
		<button class="pill-accent" onclick={saveSection}>{t('common.ok')}</button>
	{/snippet}
</Modal>
