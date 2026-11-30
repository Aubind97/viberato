<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Range from '#lib/components/Range.svelte';
	import Segmented from '#lib/components/Segmented.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import Toggle from '#lib/components/Toggle.svelte';
	import {
		History,
		addSection,
		gridStep,
		quantize,
		removeNotes,
		setSignatureAt,
		setTempoAt,
		snapTick,
		splitAt,
		type Snap
	} from '#lib/core/edit.ts';
	import { PART, type Score } from '#lib/core/score.ts';
	import { bars as barList } from '#lib/core/tempo.ts';
	import { loadScore, saveScore } from '#lib/db.ts';
	import { editorGestures, type Tool } from '#lib/editor-gestures.ts';
	import { Engine } from '#lib/engine.svelte.ts';
	import { t, type TKey } from '#lib/i18n.ts';
	import { PIANO_RANGE, noteName } from '#lib/instruments/piano.ts';
	import { inControl } from '#lib/keys.ts';
	import { brushOptions, snapOptions, toolOptions } from '#lib/options.ts';
	import { onMount } from 'svelte';

	const id = page.params.id!;
	const engine = new Engine();
	engine.listenOnly = true;

	let host: HTMLDivElement;
	// Raw: thousands of notes stay out of Svelte's deep proxies.
	let doc = $state.raw<Score | null>(null);
	let title = $state('');
	let history: History;
	const selection = new Set<number>();

	let tool = $state<Tool>('pan');
	let snap = $state<Snap>('1/8');
	let selCount = $state(0);
	let saving = $state(false);
	let quantizeLengths = $state(false);
	let splitPitch = $state(60);
	let velocity = $state(80);
	let bpm = $state(120);
	let sigNum = $state(4);
	let sigDen = $state(4);
	let missing = $state(false);
	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	function save() {
		clearTimeout(saveTimer);
		saveTimer = undefined;
		if (!doc) return;
		saving = true;
		void saveScore(doc).then(() => (saving = false));
	}

	function changed() {
		engine.load(doc!);
		saving = true;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(save, 1200);
	}

	let velocityEdit = false;
	let reloadQueued = false;
	/** Coalesces bursts of edits (slider drags) into one reload per frame. */
	function reloadSoon() {
		if (reloadQueued) return;
		reloadQueued = true;
		requestAnimationFrame(() => {
			reloadQueued = false;
			changed();
		});
	}

	function selectionChanged() {
		velocityEdit = false;
		selCount = selection.size;
		if (selection.size && doc) {
			const vs = [...selection].map((i) => doc!.notes[i].velocity);
			velocity = Math.round(vs.reduce((a, b) => a + b, 0) / vs.length);
		}
	}

	/** Runs an edit as one undo step. */
	function edit(fn: (s: Score) => void) {
		if (!doc) return;
		history.checkpoint();
		fn(doc);
		changed();
	}

	function undo() {
		if (history.undo()) clearAndRefresh();
	}
	function redo() {
		if (history.redo()) clearAndRefresh();
	}
	function clearAndRefresh() {
		selection.clear();
		selectionChanged();
		changed();
	}

	const playheadTick = () =>
		engine.prepared ? Math.round(engine.prepared.map.toTick(engine.clock.time())) : 0;
	const playheadBar = () => (doc ? snapTick(doc, 'bar', playheadTick()) : 0);

	function readPlayhead() {
		if (!doc || !engine.prepared) return;
		const tick = playheadTick();
		bpm = Math.round(engine.prepared.map.bpmAt(tick));
		const sig = barList(doc.ppq, doc.timeSignatures, tick + 1).at(-1);
		if (sig) [sigNum, sigDen] = [sig.numerator, sig.denominator];
	}

	onMount(() => {
		let gestures: ReturnType<typeof editorGestures> | null = null;
		void (async () => {
			doc = await loadScore(id);
			if (!doc) return (missing = true);
			title = doc.title;
			history = new History(doc);
			await engine.mount(host);
			engine.load(doc);
			readPlayhead();
			gestures = editorGestures(host, {
				engine,
				doc: () => doc!,
				selection,
				tool: () => tool,
				snap: () => snap,
				checkpoint: () => history.checkpoint(),
				changed,
				selectionChanged
			});
			const g = gestures;
			engine.decorate = (f) => {
				f.selection = selection;
				f.marquee = g.state.marquee;
				if (snap !== 'bar' && snap !== 'off' && engine.prepared && doc) {
					const map = engine.prepared.map;
					const step = gridStep(doc, snap);
					const from = Math.ceil(map.toTick(Math.max(0, f.time)) / step) * step;
					const to = map.toTick(f.time + f.secondsPerScreen);
					if ((to - from) / step < 200) {
						f.grid = [];
						for (let tick = from; tick < to; tick += step) f.grid.push(map.toSeconds(tick));
					}
				}
			};
		})();
		return () => {
			gestures?.destroy();
			if (saveTimer) save();
			engine.destroy();
		};
	});

	function onKey(e: KeyboardEvent) {
		if (inControl(e)) return;
		const mod = e.ctrlKey || e.metaKey;
		if (mod && e.key === 'z') (e.shiftKey ? redo : undo)();
		else if (mod && e.key === 'y') redo();
		else if (mod && e.key === 'a') {
			e.preventDefault();
			doc?.notes.forEach((_, i) => selection.add(i));
			selectionChanged();
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.size)
			edit((s) => (removeNotes(s, selection), selection.clear(), selectionChanged()));
		else if (e.code === 'Space') {
			e.preventDefault();
			engine.toggle();
		}
	}
</script>

<svelte:head><title>{t('editor.title')} · {title}</title></svelte:head>
<svelte:window onkeydown={onKey} />

<div class="fixed inset-0 flex overflow-hidden bg-bg select-none">
	<div class="relative min-w-0 flex-1">
		<div bind:this={host} class="absolute inset-0 touch-none"></div>

		{#if missing}
			<div class="absolute inset-0 flex items-center justify-center text-muted">{t('common.notFound')}</div>
		{/if}

		<div class="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-4">
			<div
				class="pointer-events-auto flex items-center gap-2 rounded-full border border-border bg-surface/90 p-1 pr-4 shadow-sm backdrop-blur"
			>
				<a class="icon-btn" href={resolve('/')} aria-label={t('practice.back')}><Icon name="back" /></a>
				<Badge {title} size={32} vt="badge-{id}" />
				<span class="max-w-[30vw] truncate font-semibold">{title}</span>
				<span class="text-xs text-muted">{saving ? t('editor.saving') : t('editor.save')}</span>
			</div>
			<div
				class="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-surface/90 p-1 shadow-sm backdrop-blur"
			>
				<button class="icon-btn" onclick={undo} aria-label={t('editor.undo')}
					><Icon name="undo" size={18} /></button
				>
				<button class="icon-btn" onclick={redo} aria-label={t('editor.redo')}
					><Icon name="redo" size={18} /></button
				>
				<button
					class="icon-btn"
					aria-label={t('practice.loop')}
					onclick={() => (engine.loop ? engine.setLoop(null) : engine.loopBars(4))}
					><Icon name={engine.loop ? 'x' : 'loop'} size={18} /></button
				>
				<button
					class="flex size-10 items-center justify-center rounded-full border border-ink bg-accent text-accent-ink"
					onclick={() => engine.toggle()}
					aria-label={t('editor.listen')}
					><Icon name={engine.ui.playing ? 'pause' : 'play'} size={18} /></button
				>
			</div>
		</div>

		<div
			class="absolute inset-x-4 mx-auto max-w-4xl rounded-2xl border border-border bg-surface/95 p-3 shadow-lg backdrop-blur"
			style:bottom="calc({engine.ui.keyboardHeight}px + 1rem)"
		>
			<Timeline {engine} sections={doc?.sections} />
		</div>
	</div>

	<aside class="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l border-border bg-sidebar p-4">
		<Segmented label={t('editor.title')} options={toolOptions} bind:value={tool} />
		<Segmented title label={t('editor.paint')} options={brushOptions} bind:value={tool} />
		<Segmented title size="sm" label={t('editor.snap')} options={snapOptions} bind:value={snap} />

		<section class="flex flex-col gap-3">
			<div class="flex items-center justify-between">
				<p class="label">{t('editor.selected', { n: selCount })}</p>
				<div class="flex gap-1">
					<button
						class="pill-ghost h-8 px-3 text-xs"
						onclick={() => {
							doc?.notes.forEach((_, i) => selection.add(i));
							selectionChanged();
						}}>{t('editor.selectAll')}</button
					>
					<button
						class="pill-ghost h-8 px-3 text-xs"
						disabled={!selCount}
						onclick={() => {
							selection.clear();
							selectionChanged();
						}}>{t('editor.clear')}</button
					>
				</div>
			</div>
			<div class="grid grid-cols-3 gap-1">
				{#each [PART.left, PART.right, PART.ignore] as part (part)}
					<button
						class="pill-outline h-9 text-xs"
						disabled={!selCount}
						onclick={() => edit((s) => selection.forEach((i) => (s.notes[i].part = part)))}
					>
						<span
							class="size-2 rounded-full {part === PART.left
								? 'bg-hand-left'
								: part === PART.right
									? 'bg-hand-right'
									: 'bg-muted'}"
						></span>
						{t(`part.${part}` as TKey)}
					</button>
				{/each}
			</div>
			<div class="flex items-center gap-2">
				<button
					class="pill-outline h-9 flex-1 text-xs"
					disabled={!selCount}
					onclick={() => edit((s) => splitAt(s, selection, splitPitch))}
				>
					{t('editor.splitAt')}
				</button>
				<button
					class="icon-btn size-9"
					onclick={() => (splitPitch = Math.max(PIANO_RANGE[0], splitPitch - 1))}
					aria-label={t('piece.splitLower')}>−</button
				>
				<span class="w-10 text-center font-mono text-sm">{noteName(splitPitch)}</span>
				<button
					class="icon-btn size-9"
					onclick={() => (splitPitch = Math.min(PIANO_RANGE[1], splitPitch + 1))}
					aria-label={t('piece.splitHigher')}>+</button
				>
			</div>
			<Range
				label={t('editor.velocity')}
				bind:value={
					() => velocity,
					(v) => {
						velocity = v;
						if (!selection.size || !doc) return;
						if (!velocityEdit) history.checkpoint(); // one undo step per selection
						velocityEdit = true;
						selection.forEach((i) => (doc!.notes[i].velocity = v));
						reloadSoon();
					}
				}
				min={1}
				max={127}
				step={1}
				format={(v) => String(v)}
			/>
			<button
				class="pill-outline h-9 text-xs"
				disabled={!selCount}
				onclick={() => edit((s) => quantize(s, selection, snap, quantizeLengths))}
			>
				{t('editor.quantize')}
			</button>
			<Toggle label={t('editor.quantizeLength')} bind:checked={quantizeLengths} />
			<button
				class="pill h-9 text-xs text-danger hover:bg-danger/10"
				disabled={!selCount}
				onclick={() => edit((s) => (removeNotes(s, selection), selection.clear(), selectionChanged()))}
			>
				<Icon name="trash" size={14} />{t('editor.delete')}
			</button>
		</section>

		<section class="flex flex-col gap-2">
			<div class="flex items-center justify-between">
				<p class="label">{t('editor.tempo')} · {t('editor.timeSignature')}</p>
				<button class="text-xs font-semibold underline" onclick={readPlayhead}
					>{t('editor.readPlayhead')}</button
				>
			</div>
			<div class="flex items-center gap-2">
				<input
					type="number"
					min="10"
					max="400"
					class="h-9 w-20 rounded-xl border border-border bg-surface px-2"
					bind:value={bpm}
				/>
				<span class="text-sm text-muted">{t('editor.bpm')}</span>
				<button
					class="ml-auto pill-outline h-9 text-xs"
					onclick={() => edit((s) => setTempoAt(s, playheadBar(), bpm))}>{t('editor.addTempo')}</button
				>
			</div>
			<div class="flex items-center gap-2">
				<input
					type="number"
					min="1"
					max="16"
					class="h-9 w-14 rounded-xl border border-border bg-surface px-2"
					bind:value={sigNum}
				/>
				<span>/</span>
				<select class="h-9 rounded-xl border border-border bg-surface px-2" bind:value={sigDen}>
					{#each [2, 4, 8, 16] as d (d)}<option value={d}>{d}</option>{/each}
				</select>
				<button
					class="ml-auto pill-outline h-9 text-xs"
					onclick={() => edit((s) => setSignatureAt(s, playheadBar(), sigNum, sigDen))}
					>{t('editor.addSignature')}</button
				>
			</div>
		</section>

		{#if engine.loop}
			<button
				class="pill-accent"
				onclick={() => edit((s) => addSection(s, engine.prepared!.map, engine.loop!, ''))}
				>{t('practice.saveSection')}</button
			>
		{/if}
	</aside>
</div>
